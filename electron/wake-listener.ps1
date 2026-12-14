param(
  [Parameter(Mandatory = $true)][string]$GrammarFile,
  [string]$WaveFile = '',
  [double]$MinConfidence = 0.50
)
# MYRAA offline wake-word listener.
# Uses the Windows System.Speech recognizer (no network, no extra model files).
# Prints "READY" once listening and "WAKE <text> <confidence>" on a match.
# A caller cannot start two listeners: a named mutex makes the second exit.
# The listener also exits if MYRAA's main process disappears, so a crash never
# leaves a process holding the microphone forever.
$ErrorActionPreference = 'Stop'

function Emit([string]$line) {
  [Console]::Out.WriteLine($line)
  [Console]::Out.Flush()
}

$mutex = $null
$acquired = $false
try {
  $mutex = New-Object System.Threading.Mutex($false, 'Local\MYRAAWakeWordListener')
  try {
    $acquired = $mutex.WaitOne(0)
  } catch [System.Threading.AbandonedMutexException] {
    $acquired = $true
  } catch {
    $acquired = $false
  }
  if (-not $acquired) {
    Emit 'BUSY'
    exit 0
  }

  Add-Type -AssemblyName System.Speech

  $phrases = @()
  $raw = Get-Content -LiteralPath $GrammarFile -Raw -Encoding UTF8
  # Windows PowerShell 5.1 hands back the whole JSON array as one pipeline
  # object, so materialise it first and only then enumerate it.
  $parsed = $raw | ConvertFrom-Json
  foreach ($p in @($parsed)) {
    $text = ([string]$p).Trim()
    if ($text) { $phrases += $text }
  }
  if ($phrases.Count -eq 0) { throw 'No wake phrases configured.' }

  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine
  $choices = New-Object System.Speech.Recognition.Choices
  foreach ($p in $phrases) { $choices.Add($p) }
  $builder = New-Object System.Speech.Recognition.GrammarBuilder
  $builder.Culture = New-Object System.Globalization.CultureInfo('en-US')
  $builder.Append($choices)
  $engine.LoadGrammar((New-Object System.Speech.Recognition.Grammar($builder)))
  if ($WaveFile) {
    $engine.SetInputToWaveFile($WaveFile)
  } else {
    $engine.SetInputToDefaultAudioDevice()
  }
  $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(250)

  $parentId = 0
  if (-not $WaveFile) {
    try { $parentId = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId } catch { $parentId = 0 }
  }

  Emit 'READY'

  $lastText = ''
  $lastAt = [DateTime]::MinValue
  while ($true) {
    if ($parentId -gt 0) {
      $parent = Get-Process -Id $parentId -ErrorAction SilentlyContinue
      if (-not $parent) { break }
    }
    $result = $null
    try {
      $result = $engine.Recognize([TimeSpan]::FromSeconds(10))
    } catch {
      Emit ('ERROR ' + $_.Exception.Message)
      break
    }
    if ($null -eq $result) { continue }
    if ($result.Confidence -lt $MinConfidence) { continue }
    $now = [DateTime]::UtcNow
    if ($result.Text -eq $lastText -and ($now - $lastAt).TotalSeconds -lt 2.5) { continue }
    $lastText = $result.Text
    $lastAt = $now
    Emit ('WAKE ' + $result.Text + ' ' + [math]::Round($result.Confidence, 3))
  }
} catch {
  Emit ('ERROR ' + $_.Exception.Message)
  exit 1
} finally {
  if ($mutex -and $acquired) {
    try { $mutex.ReleaseMutex() } catch { }
    try { $mutex.Dispose() } catch { }
  }
}
