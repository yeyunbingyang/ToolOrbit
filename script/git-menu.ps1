param([string]$WorkspaceRoot, [string[]]$PluginPath, [switch]$List)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$git = (Get-Command git -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source

function Get-Repository([string]$Directory) {
    $ErrorActionPreference = 'Continue'
    $top = & $git -C $Directory rev-parse --show-toplevel 2>$null
    if ($LASTEXITCODE -ne 0) { return }
    $top = [IO.Path]::GetFullPath($top)
    if ($top -ne [IO.Path]::GetFullPath($Directory)) {
        & $git -C $top check-ignore -- $Directory | Out-Null
        if ($LASTEXITCODE -ne 1) { return }
    }
    $top
}

function Get-Inventory {
    [pscustomobject]@{ Type = '主仓库'; Path = $projectRoot; Repo = Get-Repository $projectRoot }
    $appsRoot = Join-Path $projectRoot 'modules/apps'
    $legacyRoot = Join-Path $projectRoot 'plugins'
    $privateRoot = Join-Path $appsRoot 'private'
    $legacyPrivate = Join-Path $legacyRoot 'private'
    foreach ($root in @($privateRoot, $legacyPrivate)) {
        if (Test-Path -LiteralPath $root -PathType Container) {
            [pscustomobject]@{ Type = '私有汇总'; Path = $root; Repo = Get-Repository $root }
        }
    }
    $groups = [ordered]@{
        '公共应用' = Join-Path $appsRoot 'public'
        '私有应用' = $privateRoot
        '旧公共应用' = Join-Path $legacyRoot 'public'
        '旧私有应用' = $legacyPrivate
        '旧位置插件' = $legacyRoot
        '浏览器扩展' = Join-Path $projectRoot 'modules/browser-extensions'
    }
    $toolsRoot = Join-Path $projectRoot 'modules/tools'
    if (Test-Path -LiteralPath $toolsRoot -PathType Container) {
        [pscustomobject]@{ Type = '独立工具'; Path = $toolsRoot; Repo = Get-Repository $toolsRoot }
    }
    if ($WorkspaceRoot) { $groups['外部插件'] = Join-Path $WorkspaceRoot 'Plugins' }
    foreach ($group in $groups.Keys) {
        $folder = $groups[$group]
        if (-not (Test-Path -LiteralPath $folder -PathType Container)) { continue }
        foreach ($entry in Get-ChildItem -LiteralPath $folder -Directory | Sort-Object Name) {
            if ($entry.Name.StartsWith('.') -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }
            if ($group -eq '旧位置插件' -and $entry.Name -in @('public', 'private')) { continue }
            [pscustomobject]@{ Type = $group; Path = $entry.FullName; Repo = Get-Repository $entry.FullName }
        }
    }
    foreach ($path in $PluginPath) {
        if (Test-Path -LiteralPath $path -PathType Container) {
            $resolved = (Resolve-Path -LiteralPath $path).Path
            [pscustomobject]@{ Type = '手动登记插件'; Path = $resolved; Repo = Get-Repository $resolved }
        }
    }
}

function Invoke-RepositoryMenu([string]$Repo) {
    while ($true) {
        Write-Host "`n仓库 $Repo"
        & $git -C $Repo status --short --branch
        Write-Host '[1] 工作区差异  [2] 暂存差异  [3] 最近提交  [4] 获取远端'
        Write-Host '[5] 快进拉取    [6] 暂存路径  [7] 提交暂存区 [8] 推送当前分支到 origin'
        Write-Host '[0] 返回'
        switch (Read-Host '选择操作') {
            '0' { return }
            '1' { & $git -C $Repo diff }
            '2' { & $git -C $Repo diff --cached }
            '3' { & $git -C $Repo log -10 --oneline }
            '4' { & $git -C $Repo fetch origin }
            '5' { & $git -C $Repo pull --ff-only }
            '6' {
                $pathspec = Read-Host '输入相对仓库根目录的文件或目录路径'
                if ($pathspec.Trim()) { & $git --literal-pathspecs -C $Repo add -- $pathspec }
            }
            '7' {
                & $git -C $Repo diff --cached --stat
                $message = Read-Host '输入提交说明，留空返回'
                if ($message.Trim()) { & $git -C $Repo commit -m $message }
            }
            '8' {
                $branch = & $git -C $Repo branch --show-current
                if (-not $branch) {
                    Write-Host '请先切换到分支。'
                    continue
                }
                Write-Host "推送目标 origin/$branch"
                if ((Read-Host '输入 YES 确认推送') -ceq 'YES') {
                    & $git -C $Repo push origin "HEAD:refs/heads/$branch"
                }
            }
        }
    }
}

while ($true) {
    $inventory = @(Get-Inventory)
    $repositories = @($inventory | ForEach-Object { $_.Repo } | Where-Object { $_ } | Select-Object -Unique)
    Write-Host "`nToolOrbit Git 管理"
    for ($index = 0; $index -lt $repositories.Count; $index++) {
        Write-Host ("[{0}] {1}" -f ($index + 1), $repositories[$index])
    }
    foreach ($item in $inventory) {
        $number = [array]::IndexOf($repositories, $item.Repo) + 1
        $target = if ($number) { "仓库 $number" } else { '无可管理仓库' }
        Write-Host ("{0} | {1} | {2}" -f $item.Type, $item.Path, $target)
    }
    if ($List) { break }
    Write-Host '[W] 设置外部工作区  [P] 添加插件目录  [R] 刷新  [0] 退出'
    $choice = Read-Host '选择仓库编号或操作'
    switch ($choice) {
        '0' { exit 0 }
        'W' {
            $path = (Read-Host '输入 ToolOrbit 工作区根目录，留空清除').Trim().Trim('"')
            if (-not $path) { $WorkspaceRoot = $null }
            elseif (Test-Path -LiteralPath $path -PathType Container) {
                $WorkspaceRoot = (Resolve-Path -LiteralPath $path).Path
            } else { Write-Host '目录不存在。' }
        }
        'P' {
            $path = (Read-Host '输入手动登记的插件目录').Trim().Trim('"')
            if ($path -and (Test-Path -LiteralPath $path -PathType Container)) {
                $PluginPath = @($PluginPath | Where-Object { $_ }) + (Resolve-Path -LiteralPath $path).Path
            } else { Write-Host '目录不存在。' }
        }
        'R' { }
        default {
            $number = 0
            if ([int]::TryParse($choice, [ref]$number) -and $number -ge 1 -and $number -le $repositories.Count) {
                Invoke-RepositoryMenu $repositories[$number - 1]
            }
        }
    }
}
