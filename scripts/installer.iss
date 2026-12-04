#ifndef AppVersion
  #define AppVersion "1.3.0"
#endif

[Setup]
AppId={{8E9A5D1B-4C72-4D90-9A15-6F31E8B4A7C2}
AppName=Antigravity Chat Manager
AppVersion={#AppVersion}
AppVerName=Antigravity Chat Manager {#AppVersion}
AppPublisher=weinibeer
AppPublisherURL=https://github.com/weinibeer/antigravity-chat-manager
AppSupportURL=https://github.com/weinibeer/antigravity-chat-manager/issues
AppUpdatesURL=https://github.com/weinibeer/antigravity-chat-manager/releases
PrivilegesRequired=lowest
DefaultDirName={%USERPROFILE}\.gemini\config\plugins\antigravity-chat-manager
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=no
Uninstallable=yes
CreateUninstallRegKey=yes
UninstallFilesDir={localappdata}\AntigravityChatManager\uninstall
UninstallDisplayName=Antigravity Chat Manager {#AppVersion}
UninstallDisplayIcon={localappdata}\AntigravityChatManager\uninstall\logo.ico
SetupIconFile=..\assets\logo.ico
LicenseFile=..\LICENSE
OutputDir=..\release
OutputBaseFilename=AntigravityChatManager-{#AppVersion}-Setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ChangesEnvironment=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "localizezh"; Description: "Also install Antigravity Chinese UI patch / 同时安装反重力官方界面中文汉化 (via Antigravity-Chinese-Localization, MIT)"; Flags: unchecked

[Messages]
WelcomeLabel2=This will install Antigravity Chat Manager {#AppVersion} for Google Antigravity (v2.36+ / v2.37 / v2.38 verified) into your user profile.%n%n将为本机 Google Antigravity 安装 Antigravity Chat Manager {#AppVersion} 插件，并自动开启右侧 Sidecar 面板（无需另装 Node.js，自动修复中文用户名路径）。%n%nPlease close Google Antigravity before continuing for best results (建议安装前先关闭 Antigravity).
FinishedLabel=Antigravity Chat Manager {#AppVersion} has been installed!%n%n安装完成！请完全退出并重启 Google Antigravity，在会话右侧点击「+」→ Antigravity Chat Manager 即可使用。

[Files]
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\README.en.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\README.ja.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\plugin.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\mcp_config.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\assets\logo.svg"; DestDir: "{app}\assets"; Flags: ignoreversion
Source: "..\assets\logo.ico"; DestDir: "{localappdata}\AntigravityChatManager\uninstall"; Flags: ignoreversion
Source: "..\scripts\check-runtime.cmd"; DestDir: "{app}\scripts"; Flags: ignoreversion
Source: "..\dist\index.html"; DestDir: "{app}\dist"; Flags: ignoreversion
Source: "..\dist\server.cjs"; DestDir: "{app}\dist"; Flags: ignoreversion
Source: "..\dist\localize-cli.cjs"; DestDir: "{app}\dist"; Flags: ignoreversion
Source: "..\dist\THIRD-PARTY-NOTICES.txt"; DestDir: "{app}\dist"; Flags: ignoreversion
Source: "..\dist\native-ui.js"; DestDir: "{app}\dist"; Flags: ignoreversion
Source: "..\dist\native.html"; DestDir: "{app}\dist"; Flags: ignoreversion
Source: "..\dist\native.css"; DestDir: "{app}\dist"; Flags: ignoreversion
Source: "..\sidecars\native\sidecar.json"; DestDir: "{app}\sidecars\native"; Flags: ignoreversion
Source: "..\dist\native-sidecar.mjs"; DestDir: "{app}\sidecars\native"; DestName: "main.mjs"; Flags: ignoreversion
Source: "..\scripts\post-install.ps1"; DestDir: "{tmp}"; Flags: deleteafterinstall

[Run]
Filename: "powershell.exe"; Parameters: "{code:BuildPostInstallParams}"; Flags: runhidden waituntilterminated; StatusMsg: "Configuring Antigravity Chat Manager plugin and sidecar pane..."

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
function PsEscape(const S: String): String;
begin
  Result := S;
  StringChangeEx(Result, '''', '''''', True);
end;

function BuildPostInstallParams(Param: String): String;
var
  ScriptPath, TargetHome, PluginDir, Extra: String;
begin
  ScriptPath := PsEscape(ExpandConstant('{tmp}\post-install.ps1'));
  TargetHome := PsEscape(ExpandConstant('{%USERPROFILE}'));
  PluginDir  := PsEscape(ExpandConstant('{app}'));
  Extra := '';
  if WizardSilent then
    Extra := Extra + ' -Silent';
  if WizardIsTaskSelected('localizezh') then
    Extra := Extra + ' -LocalizeZh';
  Result := '-NoProfile -WindowStyle Hidden -Command "& ([ScriptBlock]::Create([IO.File]::ReadAllText(''' + ScriptPath + ''',[Text.Encoding]::UTF8))) -TargetHome ''' + TargetHome + ''' -PluginDir ''' + PluginDir + '''' + Extra + '"';
end;
