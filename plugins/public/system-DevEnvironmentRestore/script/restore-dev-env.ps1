[CmdletBinding()]
param(
    [ValidateSet('Menu','Original','Latest','Python','JavaMaven','Node')]
    [string]$Mode = 'Menu'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

try {
    $Utf8 = New-Object System.Text.UTF8Encoding($false)
    [Console]::OutputEncoding = $Utf8
    $OutputEncoding = $Utf8
}
catch {}

$ScriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackupDir = Join-Path $ScriptRoot 'dev-env-backup'
$ManifestFile = Join-Path $BackupDir 'manifest.json'
$LogFile = Join-Path $ScriptRoot 'restore-dev-env.log'
$ExitCode = 0

$LatestJavaPackage = 'EclipseAdoptium.Temurin.21.JDK'
$LatestPythonPackage = 'Python.Python.3.14'
$LatestNodePackage = 'OpenJS.NodeJS.LTS'
$GitPackage = 'Git.Git'
$LatestMavenVersion = '3.9.16'

function Test-Command {
    param([Parameter(Mandatory=$true)][string]$Name)
    return $null -ne (Get-Command $Name -ErrorAction SilentlyContinue)
}

function Write-Step {
    param([string]$Text)
    Write-Host "`n==> $Text" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Text)
    Write-Host "    [成功] $Text" -ForegroundColor Green
}

function Refresh-ProcessPath {
    $MachinePath = [Environment]::GetEnvironmentVariable('Path','Machine')
    $UserPath = [Environment]::GetEnvironmentVariable('Path','User')
    $env:Path = "$MachinePath;$UserPath"
}

function Get-CommandOutput {
    param([string]$Name,[string[]]$Arguments=@())
    if (-not (Test-Command $Name)) { return '' }
    try { return ((& $Name @Arguments 2>&1) | Out-String).Trim() }
    catch { return '' }
}

function Get-RegexValue {
    param([string]$Text,[string]$Pattern,[int]$Group=1)
    if ([string]::IsNullOrWhiteSpace($Text)) { return $null }
    $Match = [regex]::Match($Text,$Pattern,[System.Text.RegularExpressions.RegexOptions]::Multiline)
    if ($Match.Success) { return $Match.Groups[$Group].Value.Trim() }
    return $null
}

function Get-JavaMajor {
    param([string]$Version)
    if ([string]::IsNullOrWhiteSpace($Version)) { return 0 }
    $Parts = $Version -split '[._+-]'
    if ($Parts.Count -eq 0) { return 0 }
    if ($Parts[0] -eq '1' -and $Parts.Count -gt 1) {
        try { return [int]$Parts[1] } catch { return 0 }
    }
    try { return [int]$Parts[0] } catch { return 0 }
}

function Get-MajorMinor {
    param([string]$Version)
    if ([string]::IsNullOrWhiteSpace($Version)) { return $null }
    $Match = [regex]::Match($Version,'^(\d+)\.(\d+)')
    if ($Match.Success) { return "$($Match.Groups[1].Value).$($Match.Groups[2].Value)" }
    return $null
}

function Resolve-WingetVersion {
    param([string]$Id,[string]$RequestedVersion)
    if ([string]::IsNullOrWhiteSpace($RequestedVersion)) { return $null }

    try {
        $Lines = @(& winget show --id $Id --exact --versions --accept-source-agreements 2>$null)
        foreach ($Line in $Lines) {
            $Value = ("$Line").Trim()
            if ($Value -eq $RequestedVersion) { return $Value }
        }
        foreach ($Line in $Lines) {
            $Value = ("$Line").Trim()
            if ($Value.StartsWith("$RequestedVersion.")) {
                $Suffix = $Value.Substring($RequestedVersion.Length + 1)
                if ($Suffix -match '^\d+(\.\d+)*$') { return $Value }
            }
        }
    }
    catch {}
    return $null
}

function Install-WingetPackage {
    param(
        [Parameter(Mandatory=$true)][string]$Id,
        [Parameter(Mandatory=$true)][string]$Name,
        [string]$RequestedVersion,
        [bool]$AllowFallback = $true
    )

    $WingetArgs = @(
        'install','--id',$Id,'--exact','--source','winget',
        '--accept-source-agreements','--accept-package-agreements',
        '--silent','--disable-interactivity'
    )

    if (-not [string]::IsNullOrWhiteSpace($RequestedVersion)) {
        $Resolved = Resolve-WingetVersion $Id $RequestedVersion
        if (-not [string]::IsNullOrWhiteSpace($Resolved)) {
            Write-Host "    [安装] $Name $Resolved ($Id)"
            $WingetArgs += @('--version',$Resolved)
        }
        elseif ($AllowFallback) {
            Write-Warning "$Name 的原版本 $RequestedVersion 在当前 WinGet 源中不可用，将退到该软件包当前可用版本：$Id"
            Write-Host "    [安装] $Name 当前可用版本 ($Id)"
        }
        else {
            Write-Warning "$Name 的原版本 $RequestedVersion 在当前 WinGet 源中不可用，已跳过。"
            return
        }
    }
    else {
        Write-Host "    [安装] $Name ($Id)"
    }

    & winget @WingetArgs
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "$Name 安装返回退出码 $LASTEXITCODE。它可能已经安装，或需要手动检查。"
    }
    Refresh-ProcessPath
}

function Get-JavaPackageId {
    param([string]$Vendor,[int]$Major)

    if ($Major -le 0) { return $LatestJavaPackage }
    if ($Vendor -match 'Oracle') { return "Oracle.JDK.$Major" }
    if ($Vendor -match 'Microsoft') { return "Microsoft.OpenJDK.$Major" }
    if ($Vendor -match 'Eclipse|Adoptium|Temurin') { return "EclipseAdoptium.Temurin.$Major.JDK" }

    Write-Warning "暂未为 Java Vendor [$Vendor] 建立直接映射，将使用 Temurin $Major 作为兼容回退。"
    return "EclipseAdoptium.Temurin.$Major.JDK"
}

function Set-JavaHome {
    param([string]$Home)
    if ([string]::IsNullOrWhiteSpace($Home) -or -not (Test-Path (Join-Path $Home 'bin\java.exe'))) {
        return $false
    }
    [Environment]::SetEnvironmentVariable('JAVA_HOME',$Home,'User')
    $env:JAVA_HOME = $Home
    Write-Ok "JAVA_HOME=$Home"
    return $true
}

function Get-CurrentJavaInfo {
    if (-not (Test-Command 'java')) { return $null }
    $Raw = Get-CommandOutput 'java' @('-version')
    $Props = Get-CommandOutput 'java' @('-XshowSettings:properties','-version')
    return [pscustomobject]@{
        version = Get-RegexValue $Raw 'version\s+"([^"]+)"'
        vendor = Get-RegexValue $Props '^\s*java\.vendor\s*=\s*(.+)$'
        home = Get-RegexValue $Props '^\s*java\.home\s*=\s*(.+)$'
    }
}

function Configure-JavaHome {
    param([int]$PreferredMajor = 0)

    $Current = Get-CurrentJavaInfo
    if ($null -ne $Current -and (Get-JavaMajor "$($Current.version)") -eq $PreferredMajor) {
        if (Set-JavaHome "$($Current.home)") { return }
    }

    $Candidates = @()
    $Roots = @(
        (Join-Path $env:ProgramFiles 'Java'),
        (Join-Path $env:ProgramFiles 'Eclipse Adoptium'),
        (Join-Path $env:ProgramFiles 'Microsoft')
    )

    foreach ($Root in $Roots) {
        if (Test-Path $Root) {
            $Candidates += Get-ChildItem $Root -Directory -ErrorAction SilentlyContinue |
                Where-Object { Test-Path (Join-Path $_.FullName 'bin\java.exe') }
        }
    }

    foreach ($Candidate in ($Candidates | Sort-Object LastWriteTime -Descending)) {
        try {
            $Raw = ((& (Join-Path $Candidate.FullName 'bin\java.exe') -version 2>&1) | Out-String)
            $Version = Get-RegexValue $Raw 'version\s+"([^"]+)"'
            if ($PreferredMajor -le 0 -or (Get-JavaMajor $Version) -eq $PreferredMajor) {
                if (Set-JavaHome $Candidate.FullName) { return }
            }
        }
        catch {}
    }

    Write-Warning '无法自动识别 JAVA_HOME，请稍后手动检查。'
}

function Set-MavenHome {
    param([string]$Home)
    if ([string]::IsNullOrWhiteSpace($Home) -or -not (Test-Path (Join-Path $Home 'bin\mvn.cmd'))) {
        return $false
    }

    [Environment]::SetEnvironmentVariable('MAVEN_HOME',$Home,'User')
    $env:MAVEN_HOME = $Home

    $MavenBin = Join-Path $Home 'bin'
    $UserPath = [Environment]::GetEnvironmentVariable('Path','User')
    $Parts = @($UserPath -split ';' | Where-Object { $_ -and $_.Trim() })
    $Parts = @($Parts | Where-Object { $_ -notmatch '(?i)apache-maven-[^\\;]+\\bin$' })
    if ($Parts -notcontains $MavenBin) { $Parts += $MavenBin }

    [Environment]::SetEnvironmentVariable('Path',($Parts -join ';'),'User')
    Refresh-ProcessPath
    Write-Ok "MAVEN_HOME=$Home"
    return $true
}

function Install-MavenVersion {
    param([Parameter(Mandatory=$true)][string]$Version)

    $CurrentRaw = Get-CommandOutput 'mvn' @('--version')
    $CurrentVersion = Get-RegexValue $CurrentRaw 'Apache Maven\s+([^\s]+)'
    $CurrentHome = Get-RegexValue $CurrentRaw '^Maven home:\s*(.+)$'

    if ($CurrentVersion -eq $Version -and (Set-MavenHome $CurrentHome)) {
        Write-Host "    [信息] 当前 Maven 已是 $Version，无需重新下载。"
        return
    }

    $MavenBase = Join-Path $env:LOCALAPPDATA 'Programs\Apache'
    $MavenHome = Join-Path $MavenBase "apache-maven-$Version"
    $MavenCmd = Join-Path $MavenHome 'bin\mvn.cmd'

    if (-not (Test-Path $MavenCmd)) {
        New-Item -ItemType Directory -Path $MavenBase -Force | Out-Null
        $Zip = Join-Path $env:TEMP "apache-maven-$Version-bin.zip"
        $Sha = "$Zip.sha512"
        $Relative = "maven/maven-3/$Version/binaries/apache-maven-$Version-bin.zip"
        $Bases = @('https://dlcdn.apache.org','https://archive.apache.org/dist')
        $Downloaded = $false

        foreach ($Base in $Bases) {
            $Url = "$Base/$Relative"
            try {
                Write-Host "    [下载] $Url"
                Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Zip
                Invoke-WebRequest -UseBasicParsing -Uri "$Url.sha512" -OutFile $Sha
                $Downloaded = $true
                break
            }
            catch {
                Remove-Item $Zip,$Sha -Force -ErrorAction SilentlyContinue
            }
        }

        if (-not $Downloaded) { throw "无法下载 Apache Maven $Version。" }

        $Expected = ((Get-Content $Sha -Raw).Trim() -split '\s+')[0].ToLowerInvariant()
        $Actual = (Get-FileHash $Zip -Algorithm SHA512).Hash.ToLowerInvariant()
        if ($Expected -ne $Actual) { throw "Maven $Version SHA-512 校验失败。" }
        Write-Ok "Maven $Version SHA-512 校验通过"

        Expand-Archive -LiteralPath $Zip -DestinationPath $MavenBase -Force
        Remove-Item $Zip,$Sha -Force -ErrorAction SilentlyContinue
    }
    else {
        Write-Host "    [信息] Maven $Version 已存在。"
    }

    [void](Set-MavenHome $MavenHome)
}

function Restore-PackageList {
    param([string]$File,[scriptblock]$Installer)

    if (-not (Test-Path $File)) { return }
    foreach ($Line in Get-Content $File) {
        if ([string]::IsNullOrWhiteSpace($Line) -or $Line.Trim().StartsWith('#')) { continue }
        $Package = $Line.Trim()
        try { & $Installer $Package }
        catch { Write-Warning "恢复包 [$Package] 失败：$($_.Exception.Message)" }
    }
}

function Show-ManifestSummary {
    param($Manifest)

    Write-Host "`n检测到原机备份环境：" -ForegroundColor Cyan
    Write-Host "  Git      : $($Manifest.git.version)"
    Write-Host "  Java     : $($Manifest.java.vendor) $($Manifest.java.version)"
    Write-Host "  Maven    : $($Manifest.maven.version)"
    $PyVersions = @($Manifest.python.installations | ForEach-Object { $_.version }) -join ', '
    Write-Host "  Python   : $PyVersions"
    Write-Host "  Node.js  : $($Manifest.node.version)"
    Write-Host "  npm      : $($Manifest.node.npmVersion)"
    Write-Host "  pnpm     : $($Manifest.node.pnpmVersion)"
}

function Select-RestoreMode {
    param($Manifest)

    if ($null -ne $Manifest) { Show-ManifestSummary $Manifest }
    else { Write-Warning '没有检测到 manifest.json，因此无法进行原机精确还原。' }

    Write-Host ''
    Write-Host '请选择恢复模式：' -ForegroundColor Cyan
    Write-Host '  [1] 按原机器环境尽量精确恢复（推荐）'
    Write-Host '  [2] 安装当前预设的最新稳定开发环境'
    Write-Host '  [3] 只恢复 Python（按备份版本）'
    Write-Host '  [4] 只恢复 Java / Maven（按备份版本）'
    Write-Host '  [5] 只恢复 Node / npm / pnpm（按备份版本）'
    Write-Host '  [0] 退出'

    $Choice = Read-Host '请输入数字'
    switch ($Choice) {
        '1' { return 'Original' }
        '2' { return 'Latest' }
        '3' { return 'Python' }
        '4' { return 'JavaMaven' }
        '5' { return 'Node' }
        '0' { return 'Quit' }
        default { Write-Warning '输入无效，已退出。'; return 'Quit' }
    }
}

function Restore-JavaMavenOriginal {
    param($Manifest)

    $JavaVersion = "$($Manifest.java.version)"
    $JavaMajor = Get-JavaMajor $JavaVersion
    $JavaVendor = "$($Manifest.java.vendor)"
    $CurrentJava = Get-CurrentJavaInfo

    Write-Step "恢复 Java $JavaVersion / Maven $($Manifest.maven.version)"

    if ($null -ne $CurrentJava -and "$($CurrentJava.version)" -eq $JavaVersion -and "$($CurrentJava.vendor)" -match [regex]::Escape(($JavaVendor -split '\s+')[0])) {
        Write-Host "    [信息] 当前 Java 已匹配原机版本：$JavaVendor $JavaVersion"
        if (-not (Set-JavaHome "$($CurrentJava.home)")) { Configure-JavaHome $JavaMajor }
    }
    else {
        $JavaPackage = Get-JavaPackageId $JavaVendor $JavaMajor
        Install-WingetPackage $JavaPackage "Java $JavaVersion" $JavaVersion $true
        Configure-JavaHome $JavaMajor
    }

    if (-not [string]::IsNullOrWhiteSpace("$($Manifest.maven.version)")) {
        Install-MavenVersion "$($Manifest.maven.version)"
    }
}

function Restore-PythonOriginal {
    param($Manifest)

    Write-Step '恢复备份中的所有 Python 版本与各自 pip 包'

    foreach ($Py in @($Manifest.python.installations)) {
        $Version = "$($Py.version)"
        $MajorMinor = Get-MajorMinor $Version
        if ([string]::IsNullOrWhiteSpace($MajorMinor)) {
            Write-Warning "无法解析 Python 版本：$Version"
            continue
        }

        $PackageId = "Python.Python.$MajorMinor"
        $Current = ''
        if (Test-Command 'py') {
            try { $Current = ((& py "-$MajorMinor" --version 2>&1) | Out-String).Trim() } catch {}
        }

        if ($Current -match [regex]::Escape($Version)) {
            Write-Host "    [信息] Python $Version 已安装。"
        }
        else {
            Install-WingetPackage $PackageId "Python $Version" $Version $true
        }

        Refresh-ProcessPath
        if (-not (Test-Command 'py')) {
            Write-Warning "Python $Version 安装后当前会话仍未检测到 py Launcher，请重新打开终端后再次执行恢复。"
            continue
        }

        try {
            & py "-$MajorMinor" -m pip install --upgrade pip
        }
        catch {
            Write-Warning "Python $Version pip 更新失败：$($_.Exception.Message)"
        }

        $Req = Join-Path $BackupDir "$($Py.requirementsFile)"
        if (Test-Path $Req) {
            try {
                Write-Host "    [恢复] Python $Version 包：$($Py.requirementsFile)"
                & py "-$MajorMinor" -m pip install -r $Req
            }
            catch {
                Write-Warning "Python $Version 包恢复未完全成功：$($_.Exception.Message)"
            }
        }
    }
}

function Restore-NodeOriginal {
    param($Manifest)

    Write-Step "恢复 Node.js $($Manifest.node.version) / npm $($Manifest.node.npmVersion) / pnpm $($Manifest.node.pnpmVersion)"

    $NodeVersion = "$($Manifest.node.version)"
    $CurrentNode = (Get-CommandOutput 'node' @('--version')).TrimStart('v')

    if ($CurrentNode -eq $NodeVersion) {
        Write-Host "    [信息] Node.js $NodeVersion 已安装。"
    }
    else {
        Install-WingetPackage 'OpenJS.NodeJS' "Node.js $NodeVersion" $NodeVersion $true
    }

    Refresh-ProcessPath
    if (-not (Test-Command 'npm')) {
        Write-Warning 'Node 安装后当前会话仍未找到 npm，请重新打开终端后再次运行。'
        return
    }

    if (-not [string]::IsNullOrWhiteSpace("$($Manifest.node.npmVersion)")) {
        try { & npm install -g "npm@$($Manifest.node.npmVersion)" }
        catch { Write-Warning "npm 版本恢复失败：$($_.Exception.Message)" }
    }

    if (-not [string]::IsNullOrWhiteSpace("$($Manifest.node.pnpmVersion)")) {
        try { & npm install -g "pnpm@$($Manifest.node.pnpmVersion)" }
        catch { Write-Warning "pnpm 版本恢复失败：$($_.Exception.Message)" }
    }

    $NpmPackages = Join-Path $BackupDir "$($Manifest.node.npmPackagesFile)"
    Restore-PackageList $NpmPackages { param($Pkg) & npm install -g $Pkg }

    if (Test-Command 'pnpm') {
        $PnpmPackages = Join-Path $BackupDir "$($Manifest.node.pnpmPackagesFile)"
        Restore-PackageList $PnpmPackages { param($Pkg) & pnpm add -g $Pkg }
    }
}

function Restore-OriginalAll {
    param($Manifest)

    Write-Step "恢复 Git $($Manifest.git.version)"
    $CurrentGit = Get-RegexValue (Get-CommandOutput 'git' @('--version')) 'git version\s+([^\s]+)'
    if ($CurrentGit -eq "$($Manifest.git.version)") {
        Write-Host "    [信息] Git $CurrentGit 已安装。"
    }
    else {
        Install-WingetPackage $GitPackage 'Git' "$($Manifest.git.version)" $true
    }

    Restore-JavaMavenOriginal $Manifest
    Restore-PythonOriginal $Manifest
    Restore-NodeOriginal $Manifest
}

function Restore-LatestStable {
    Write-Step '安装当前预设的最新稳定开发环境'

    Install-WingetPackage $GitPackage 'Git'
    Install-WingetPackage $LatestJavaPackage 'Temurin JDK 21'
    Configure-JavaHome 21
    Install-MavenVersion $LatestMavenVersion
    Install-WingetPackage $LatestPythonPackage 'Python 3.14'
    Install-WingetPackage $LatestNodePackage 'Node.js LTS + npm'
    Refresh-ProcessPath

    if (Test-Command 'npm') {
        try { & npm install -g pnpm }
        catch { Write-Warning "pnpm 安装失败：$($_.Exception.Message)" }
    }

    Write-Host '    [信息] 最新稳定模式不会把旧 Python requirements 强塞进新的 Python 大版本。' -ForegroundColor Yellow
}

function Show-OneVersion {
    param([string]$Label,[string]$Command,[string[]]$Arguments=@())

    Write-Host "`n[$Label]"
    if (Test-Command $Command) {
        & $Command @Arguments 2>&1 | Out-Host
    }
    else {
        Write-Host '未安装或当前 PATH 中不可用' -ForegroundColor Yellow
    }
}

function Show-FinalVersions {
    Write-Step '最终环境检查'
    Show-OneVersion 'Git' 'git' @('--version')
    Show-OneVersion 'Java' 'java' @('-version')
    Show-OneVersion 'Maven' 'mvn' @('--version')
    Show-OneVersion 'Python' 'python' @('--version')
    Show-OneVersion 'Python Launcher' 'py' @('-0p')
    Show-OneVersion 'Node.js' 'node' @('--version')
    Show-OneVersion 'npm' 'npm' @('--version')
    Show-OneVersion 'pnpm' 'pnpm' @('--version')
}

$Manifest = $null
if (Test-Path $ManifestFile) {
    try { $Manifest = Get-Content $ManifestFile -Raw -Encoding UTF8 | ConvertFrom-Json }
    catch { Write-Warning "manifest.json 读取失败：$($_.Exception.Message)" }
}

try {
    Start-Transcript -Path $LogFile -Force | Out-Null

    Write-Host '============================================================'
    Write-Host '          Windows 开发环境恢复工具 V4'
    Write-Host '============================================================'
    Write-Host "备份清单：$ManifestFile"
    Write-Host "日志文件：$LogFile"

    if ($Mode -eq 'Menu') { $Mode = Select-RestoreMode $Manifest }
    if ($Mode -eq 'Quit') {
        Write-Host '已退出恢复工具。'
    }
    else {
        if ($Mode -ne 'Latest' -and $null -eq $Manifest) {
            throw '当前模式需要 dev-env-backup\manifest.json。请先在原机器运行 backup-dev-env.bat。'
        }

        if (-not (Test-Command 'winget')) {
            throw '未检测到 winget。请先安装或更新 Microsoft App Installer。'
        }

        Write-Step '更新 WinGet 软件源'
        & winget source update | Out-Host

        switch ($Mode) {
            'Original' { Restore-OriginalAll $Manifest }
            'Latest' { Restore-LatestStable }
            'Python' { Restore-PythonOriginal $Manifest }
            'JavaMaven' { Restore-JavaMavenOriginal $Manifest }
            'Node' { Restore-NodeOriginal $Manifest }
        }

        Show-FinalVersions

        Write-Host "`n============================================================" -ForegroundColor Green
        Write-Host '            开发环境恢复流程完成 V4' -ForegroundColor Green
        Write-Host '============================================================' -ForegroundColor Green
        Write-Host "当前模式：$Mode"
        Write-Host "日志文件：$LogFile"
        Write-Host '建议关闭当前终端，再打开新的 PowerShell / CMD 后重新检查版本。'
    }
}
catch {
    $ExitCode = 1
    Write-Host "`n[错误] 恢复失败：$($_.Exception.Message)" -ForegroundColor Red
    Write-Host "日志文件：$LogFile"
}
finally {
    try { Stop-Transcript | Out-Null } catch {}
    if ($env:DEV_ENV_FROM_BAT -ne '1') {
        [void](Read-Host '按 Enter 键退出')
    }
}

exit $ExitCode
