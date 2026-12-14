param([switch]$CheckOnly)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

try {
  Add-Type -AssemblyName System.Speech

  $inputBytes = New-Object System.IO.MemoryStream
  [Console]::OpenStandardInput().CopyTo($inputBytes)
  if ($inputBytes.Length -lt 44) { exit 0 }
  $inputBytes.Position = 0

  $available = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
  if ($available.Count -eq 0) {
    throw 'Windows has no installed offline speech recognizer. Add a speech recognition language in Windows Settings.'
  }
  if ($CheckOnly) {
    [Console]::Out.WriteLine('READY ' + $available.Count)
    exit 0
  }

  $recognizerInfo = $available | Where-Object { $_.Culture.Name -eq 'en-US' } | Select-Object -First 1
  if (-not $recognizerInfo) { $recognizerInfo = $available[0] }
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($recognizerInfo.Id)
  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  $engine.InitialSilenceTimeout = [TimeSpan]::FromMilliseconds(700)
  $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(450)
  $engine.BabbleTimeout = [TimeSpan]::FromSeconds(3)
  $engine.SetInputToWaveStream($inputBytes)

  $result = $engine.Recognize([TimeSpan]::FromSeconds(18))
  if ($result -and $result.Confidence -ge 0.20) {
    [Console]::Out.Write($result.Text.Trim())
  }
  $engine.Dispose()
  $inputBytes.Dispose()
} catch {
  [Console]::Error.Write($_.Exception.Message)
  exit 1
}
