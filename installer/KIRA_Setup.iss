; KIRA Windows Multi-Part Game-Style Installer (.exe + split .bin files)
; Built with Inno Setup 6 (DiskSpanning + LZMA2)

#ifndef SourceDir
  #define SourceDir "D:\KIRA_Build\stage"
#endif
#ifndef OutputDir
  #define OutputDir "D:\KIRA_Release"
#endif

[Setup]
AppId={{8F4C2A19-5E7B-4D3A-9C1F-3A91C0105070}
AppName=KIRA
AppVersion=1.5.7
AppVerName=KIRA 1.5.7 (Local AI Desktop Companion)
AppPublisher=Arjunatwar
AppPublisherURL=https://github.com/Arjunatwar/KIRA
AppSupportURL=https://github.com/Arjunatwar/KIRA/issues
DefaultDirName={localappdata}\Programs\KIRA
DefaultGroupName=KIRA
AllowNoIcons=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
DisableProgramGroupPage=yes
InfoBeforeFile={#SourceDir}\resources\app\installer\README_Installer.txt
OutputDir={#OutputDir}
OutputBaseFilename=KIRA_Setup
SetupIconFile={#SourceDir}\resources\app\build\icon.ico
UninstallDisplayIcon={app}\resources\app\build\icon.ico
UninstallDisplayName=KIRA (Local AI Desktop Companion)
WizardStyle=modern
Compression=lzma2/fast
SolidCompression=no
LZMAUseSeparateProcess=yes
LZMANumBlockThreads=4
DiskSpanning=yes
DiskSliceSize=1800000000
SlicesPerDisk=1
MinVersion=10.0

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\KIRA"; Filename: "{app}\KIRA.exe"; WorkingDir: "{app}"; IconFilename: "{app}\resources\app\build\icon.ico"; Comment: "Launch KIRA Desktop Companion"
Name: "{group}\Uninstall KIRA"; Filename: "{uninstallexe}"
Name: "{autodesktop}\KIRA"; Filename: "{app}\KIRA.exe"; WorkingDir: "{app}"; IconFilename: "{app}\resources\app\build\icon.ico"; Comment: "Launch KIRA Desktop Companion"; Tasks: desktopicon

[Run]
Filename: "cmd.exe"; Parameters: "/c if not exist ""{app}\dist"" mklink /J ""{app}\dist"" ""{app}\resources\app\dist"""; Flags: runhidden waituntilterminated
Filename: "cmd.exe"; Parameters: "/c if exist ""{app}\resources\app\assets"" if not exist ""{app}\assets"" mklink /J ""{app}\assets"" ""{app}\resources\app\assets"""; Flags: runhidden waituntilterminated
Filename: "{app}\KIRA.exe"; WorkingDir: "{app}"; Description: "Launch KIRA"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}\dist"
Type: filesandordirs; Name: "{app}\assets"
Type: filesandordirs; Name: "{app}\resources\app\electron\offline\.runtime-temp"
Type: filesandordirs; Name: "{app}\resources\app\electron\offline\__pycache__"
