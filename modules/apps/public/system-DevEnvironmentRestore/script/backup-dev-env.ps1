[CmdletBinding()]
param()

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
$PythonDir = Join-Path $BackupDir 'python'
$JavaDir = Join-Path $BackupDir 'java'
$MavenDir = Join-Path $BackupDir 'maven'
$NodeDir = Join-Path $BackupDir 'node'
$LogFile = Join-Path $BackupDir 'backup-dev-env.log'
$ManifestFile = Join-Path $BackupDir 'manifest.json'
$ExitCode = 0

@($BackupDir,$PythonDir,$JavaDir,$MavenDir,$NodeDir) | ForEach-Object {
    New-Item -ItemType Directory -Path $_ -Force | Out-Null
}

function Test-Command {
    param([Parameter(Mandatory=$true)][string]$Name)
    return $null -ne (Get-Command $Name -ErrorAction SilentlyContinue)
}

function Invoke-Capture {
    param(
        [Parameter(Mandatory=$true)][string]$Name,
        [string[]]$Arguments = @()
    )

    if (-not (Test-Command $Name)) {
        return "[未安装] $Name"
    }

    try {
        return ((& $Name @Arguments 2>&1) | Out-String).Trim()
    }
    catch {
        return "[执行失败] $Name : $($_.Exception.Message)"
    }
}

function Get-RegexValue {
    param(
        [string]$Text,
        [string]$Pattern,
        [int]$Group = 1
    )
    if ([string]::IsNullOrWhiteSpace($Text)) { return $null }
    $Match = [regex]::Match($Text,$Pattern,[System.Text.RegularExpressions.RegexOptions]::Multiline)
    if ($Match.Success) { return $Match.Groups[$Group].Value.Trim() }
    return $null
}

function Write-Step {
    param([string]$Text)
    Write-Host "`n==> $Text" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Text)
    Write-Host "    [成功] $Text" -ForegroundColor Green
}

function Export-PythonInstallations {
    $Result = @()
    $LauncherRaw = ''

    if (Test-Command 'py') {
        try { $LauncherRaw = ((& py -0p 2>&1) | Out-String).Trim() } catch {}
    }

    if (-not [string]::IsNullOrWhiteSpace($LauncherRaw)) {
        $LauncherRaw | Set-Content -Path (Join-Path $PythonDir 'python-installations.txt') -Encoding UTF8
        $Index = 0
        foreach ($Line in ($LauncherRaw -split "`r?`n")) {
            if ($Line -match '^\s*-V:(?<tag>[^\s]+)\s*(?<default>\*)?\s+(?<path>.+?python(?:\.exe)?)\s*$') {
                $Index++
                $Tag = $Matches['tag']
                $Path = $Matches['path'].Trim()
                $IsDefault = -not [string]::IsNullOrWhiteSpace($Matches['default'])
                $Version = $null

                if (Test-Path $Path) {
                    try {
                        $VersionRaw = ((& $Path --version 2>&1) | Out-String).Trim()
                        $Version = Get-RegexValue $VersionRaw 'Python\s+([^\s]+)'
                    }
                    catch {}
                }

                if ([string]::IsNullOrWhiteSpace($Version)) { $Version = $Tag }
                $SafeVersion = ($Version -replace '[^0-9A-Za-z._-]','_')
                $ReqName = "requirements-$SafeVersion.txt"
                $ReqPath = Join-Path $PythonDir $ReqName

                if (Test-Path $ReqPath) {
                    $ReqName = "requirements-$SafeVersion-$Index.txt"
                    $ReqPath = Join-Path $PythonDir $ReqName
                }

                if (Test-Path $Path) {
                    try {
                        & $Path -m pip freeze 2>&1 | Set-Content -Path $ReqPath -Encoding UTF8
                    }
                    catch {
                        "# pip freeze 失败: $($_.Exception.Message)" | Set-Content -Path $ReqPath -Encoding UTF8
                    }
                }
                else {
                    '# Python 可执行文件不存在' | Set-Content -Path $ReqPath -Encoding UTF8
                }

                $Result += [pscustomobject][ordered]@{
                    tag = $Tag
                    version = $Version
                    path = $Path
                    isLauncherDefault = $IsDefault
                    requirementsFile = "python/$ReqName"
                }
                Write-Ok "Python $Version -> python/$ReqName"
            }
        }
    }

    if ($Result.Count -eq 0 -and (Test-Command 'python')) {
        $PythonPath = (Get-Command python -ErrorAction SilentlyContinue).Source
        $VersionRaw = Invoke-Capture 'python' @('--version')
        $Version = Get-RegexValue $VersionRaw 'Python\s+([^\s]+)'
        if ([string]::IsNullOrWhiteSpace($Version)) { $Version = 'unknown' }
        $SafeVersion = ($Version -replace '[^0-9A-Za-z._-]','_')
        $ReqName = "requirements-$SafeVersion.txt"
        try {
            & python -m pip freeze 2>&1 | Set-Content -Path (Join-Path $PythonDir $ReqName) -Encoding UTF8
        }
        catch {
            "# pip freeze 失败: $($_.Exception.Message)" | Set-Content -Path (Join-Path $PythonDir $ReqName) -Encoding UTF8
        }
        $Result += [pscustomobject][ordered]@{
            tag = (($Version -split '\.')[0..1] -join '.')
            version = $Version
            path = $PythonPath
            isLauncherDefault = $true
            requirementsFile = "python/$ReqName"
        }
        "python --version -> $Version`n$PythonPath" | Set-Content -Path (Join-Path $PythonDir 'python-installations.txt') -Encoding UTF8
        Write-Ok "Python $Version -> python/$ReqName"
    }

    return @($Result)
}

try {
    Start-Transcript -Path $LogFile -Force | Out-Null

    Write-Host '============================================================'
    Write-Host '          Windows 开发环境备份工具 V4'
    Write-Host '============================================================'
    Write-Host "备份目录：$BackupDir"
    Write-Host "清单文件：$ManifestFile"
    Write-Host "日志文件：$LogFile"

    Write-Step '1/6 正在检测基础运行时与版本'

    $GitRaw = Invoke-Capture 'git' @('--version')
    $GitVersion = Get-RegexValue $GitRaw 'git version\s+([^\s]+)'

    $JavaRaw = Invoke-Capture 'java' @('-version')
    $JavaProps = Invoke-Capture 'java' @('-XshowSettings:properties','-version')
    $JavaVersion = Get-RegexValue $JavaRaw 'version\s+"([^"]+)"'
    $JavaVendor = Get-RegexValue $JavaProps '^\s*java\.vendor\s*=\s*(.+)$'
    $JavaHome = Get-RegexValue $JavaProps '^\s*java\.home\s*=\s*(.+)$'
    if ([string]::IsNullOrWhiteSpace($JavaHome)) { $JavaHome = $env:JAVA_HOME }

    $MavenRaw = Invoke-Capture 'mvn' @('--version')
    $MavenVersion = Get-RegexValue $MavenRaw 'Apache Maven\s+([^\s]+)'
    $MavenHome = Get-RegexValue $MavenRaw '^Maven home:\s*(.+)$'
    if ([string]::IsNullOrWhiteSpace($MavenHome)) { $MavenHome = $env:MAVEN_HOME }

    $NodeRaw = Invoke-Capture 'node' @('--version')
    $NodeVersion = Get-RegexValue $NodeRaw '^v?([^\s]+)$'
    $NpmRaw = Invoke-Capture 'npm' @('--version')
    $NpmVersion = Get-RegexValue $NpmRaw '^([^\s]+)$'
    $PnpmRaw = Invoke-Capture 'pnpm' @('--version')
    $PnpmVersion = Get-RegexValue $PnpmRaw '^([^\s]+)$'

    @(
        '==== 备份时间 ====',
        (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'),
        '',
        '==== Git ====', $GitRaw,
        '',
        '==== Java ====', $JavaRaw, "JAVA_HOME=$JavaHome", "JAVA_VENDOR=$JavaVendor",
        '',
        '==== Maven ====', $MavenRaw, "MAVEN_HOME=$MavenHome",
        '',
        '==== Python ====', (Invoke-Capture 'python' @('--version')), (Invoke-Capture 'py' @('--version')),
        '',
        '==== Node.js ====', $NodeRaw,
        '',
        '==== npm ====', $NpmRaw,
        '',
        '==== pnpm ====', $PnpmRaw
    ) | Set-Content -Path (Join-Path $BackupDir 'versions.txt') -Encoding UTF8

    @($JavaRaw,'',$JavaProps,"JAVA_HOME=$JavaHome") | Set-Content -Path (Join-Path $JavaDir 'environment.txt') -Encoding UTF8
    @($MavenRaw,"MAVEN_HOME=$MavenHome") | Set-Content -Path (Join-Path $MavenDir 'environment.txt') -Encoding UTF8
    Write-Ok '基础运行时版本检测完成'

    Write-Step '2/6 正在检测所有 Python 并分别导出包列表'
    $PythonInstallations = @(Export-PythonInstallations)

    $PythonCommand = $null
    if (Test-Command 'python') {
        $PythonCommandPath = (Get-Command python -ErrorAction SilentlyContinue).Source
        $PythonCommandRaw = Invoke-Capture 'python' @('--version')
        $PythonCommandVersion = Get-RegexValue $PythonCommandRaw 'Python\s+([^\s]+)'
        $PythonCommand = [ordered]@{
            version = $PythonCommandVersion
            path = $PythonCommandPath
        }
    }

    $PyDefault = $PythonInstallations | Where-Object { $_.isLauncherDefault } | Select-Object -First 1

    if ($PythonInstallations.Count -eq 0) {
        Write-Warning '没有检测到可备份的 Python 安装。'
    }
    else {
        $PythonInstallations | ConvertTo-Json -Depth 5 | Set-Content -Path (Join-Path $PythonDir 'installations.json') -Encoding UTF8
        Write-Ok "共记录 $($PythonInstallations.Count) 个 Python 安装"
    }

    Write-Step '3/6 正在导出 npm / pnpm 全局包'
    $NpmFile = Join-Path $NodeDir 'npm-global-packages.txt'
    if (Test-Command 'npm') {
        try {
            $Raw = (& npm ls -g --depth=0 --json 2>$null) | Out-String
            $Json = $Raw | ConvertFrom-Json
            $Items = @()
            if ($Json.dependencies) {
                $Items = $Json.dependencies.PSObject.Properties |
                    Where-Object { $_.Name -notin @('npm','pnpm','corepack') } |
                    ForEach-Object { "$($_.Name)@$($_.Value.version)" } |
                    Sort-Object
            }
            if (@($Items).Count -gt 0) { $Items | Set-Content -Path $NpmFile -Encoding UTF8 }
            else { '# 没有额外 npm 全局包' | Set-Content -Path $NpmFile -Encoding UTF8 }
        }
        catch { "# npm 导出失败: $($_.Exception.Message)" | Set-Content -Path $NpmFile -Encoding UTF8 }
    }
    else { '# 未检测到 npm' | Set-Content -Path $NpmFile -Encoding UTF8 }

    $PnpmFile = Join-Path $NodeDir 'pnpm-global-packages.txt'
    if (Test-Command 'pnpm') {
        try {
            $Raw = (& pnpm list -g --depth=0 --json 2>$null) | Out-String
            $Json = $Raw | ConvertFrom-Json
            $Root = @($Json)[0]
            $Items = @()
            foreach ($Section in @('dependencies','devDependencies','optionalDependencies')) {
                $Deps = $Root.$Section
                if ($Deps) {
                    $Items += $Deps.PSObject.Properties |
                        Where-Object { $_.Name -ne 'pnpm' } |
                        ForEach-Object { "$($_.Name)@$($_.Value.version)" }
                }
            }
            $Items = @($Items | Sort-Object -Unique)
            if ($Items.Count -gt 0) { $Items | Set-Content -Path $PnpmFile -Encoding UTF8 }
            else { '# 没有额外 pnpm 全局包' | Set-Content -Path $PnpmFile -Encoding UTF8 }
        }
        catch { "# pnpm 导出失败: $($_.Exception.Message)" | Set-Content -Path $PnpmFile -Encoding UTF8 }
    }
    else { '# 未检测到 pnpm' | Set-Content -Path $PnpmFile -Encoding UTF8 }

    Copy-Item $NpmFile (Join-Path $BackupDir 'npm-global-packages.txt') -Force
    Copy-Item $PnpmFile (Join-Path $BackupDir 'pnpm-global-packages.txt') -Force
    Write-Ok 'Node 全局包清单已保存'

    Write-Step '4/6 正在保存 Maven 与 PATH 迁移信息'
    @(
        '# Maven 本地配置迁移说明',
        "# Maven 用户目录: $env:USERPROFILE\.m2",
        '# settings.xml 可能包含私服账号、密码或 Token，因此默认不自动复制。',
        '# 如确实需要迁移，请自行安全备份：',
        "# $env:USERPROFILE\.m2\settings.xml"
    ) | Set-Content -Path (Join-Path $MavenDir 'notes.txt') -Encoding UTF8
    Copy-Item (Join-Path $MavenDir 'notes.txt') (Join-Path $BackupDir 'maven-notes.txt') -Force

    @(
        '# 用户 PATH',
        [Environment]::GetEnvironmentVariable('Path','User'),
        '',
        '# 系统 PATH',
        [Environment]::GetEnvironmentVariable('Path','Machine')
    ) | Set-Content -Path (Join-Path $BackupDir 'path-snapshot.txt') -Encoding UTF8
    Write-Ok 'PATH 与 Maven 迁移说明已保存'

    Write-Step '5/6 正在生成精确还原清单 manifest.json'
    $Manifest = [ordered]@{
        schemaVersion = 4
        backupTime = (Get-Date).ToString('o')
        computerName = $env:COMPUTERNAME
        os = [ordered]@{
            caption = (Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Caption)
            version = [Environment]::OSVersion.Version.ToString()
            architecture = $env:PROCESSOR_ARCHITECTURE
        }
        git = [ordered]@{
            version = $GitVersion
        }
        java = [ordered]@{
            version = $JavaVersion
            vendor = $JavaVendor
            home = $JavaHome
        }
        maven = [ordered]@{
            version = $MavenVersion
            home = $MavenHome
        }
        python = [ordered]@{
            command = $PythonCommand
            launcherDefault = $(if ($null -ne $PyDefault) { $PyDefault.version } else { $null })
            installations = @($PythonInstallations)
        }
        node = [ordered]@{
            version = $NodeVersion
            npmVersion = $NpmVersion
            pnpmVersion = $PnpmVersion
            npmPackagesFile = 'node/npm-global-packages.txt'
            pnpmPackagesFile = 'node/pnpm-global-packages.txt'
        }
    }

    $Manifest | ConvertTo-Json -Depth 10 | Set-Content -Path $ManifestFile -Encoding UTF8
    Write-Ok '已生成 manifest.json'

    Write-Step '6/6 正在生成兼容文件与最终检查'
    if ($null -ne $PythonCommand -and -not [string]::IsNullOrWhiteSpace($PythonCommand.version)) {
        $Legacy = $PythonInstallations | Where-Object { $_.version -eq $PythonCommand.version } | Select-Object -First 1
        if ($null -ne $Legacy) {
            Copy-Item (Join-Path $BackupDir $Legacy.requirementsFile) (Join-Path $BackupDir 'pip-requirements.txt') -Force
        }
    }
    elseif ($PythonInstallations.Count -gt 0) {
        Copy-Item (Join-Path $BackupDir $PythonInstallations[0].requirementsFile) (Join-Path $BackupDir 'pip-requirements.txt') -Force
    }

    Write-Host "`n============================================================" -ForegroundColor Green
    Write-Host '            开发环境备份完成 V4' -ForegroundColor Green
    Write-Host '============================================================' -ForegroundColor Green
    Write-Host "精确还原清单：$ManifestFile"
    Write-Host "Python 安装数：$($PythonInstallations.Count)"
    Write-Host "备份目录：$BackupDir"
    Write-Host "日志文件：$LogFile"
}
catch {
    $ExitCode = 1
    Write-Host "`n[错误] 备份失败：$($_.Exception.Message)" -ForegroundColor Red
    Write-Host "日志文件：$LogFile"
}
finally {
    try { Stop-Transcript | Out-Null } catch {}
    if ($env:DEV_ENV_FROM_BAT -ne '1') {
        [void](Read-Host '按 Enter 键退出')
    }
}

exit $ExitCode
