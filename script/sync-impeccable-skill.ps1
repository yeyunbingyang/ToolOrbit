param(
    [switch]$Check
)

# 把前端优化技能本体从主项目分发到各私有插件，或只校验一致性。
# 主项目 .agents/skills/impeccable 是唯一来源，插件目录不得单独修改。
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root '.agents/skills/impeccable'
$pluginRoot = Join-Path $root 'plugins/private'

function Get-SkillManifest {
    param([string]$Path)

    $manifest = @{}
    Get-ChildItem -LiteralPath $Path -Recurse -File -Force | ForEach-Object {
        $relative = $_.FullName.Substring($Path.Length + 1)
        $manifest[$relative] = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
    return $manifest
}

function Compare-SkillManifest {
    param([hashtable]$Reference, [hashtable]$Target)

    $missing = @($Reference.Keys | Where-Object { -not $Target.ContainsKey($_) } | Sort-Object)
    $extra = @($Target.Keys | Where-Object { -not $Reference.ContainsKey($_) } | Sort-Object)
    $changed = @($Reference.Keys | Where-Object { $Target.ContainsKey($_) -and $Target[$_] -ne $Reference[$_] } | Sort-Object)

    return [pscustomobject]@{
        Missing = $missing
        Extra   = $extra
        Changed = $changed
    }
}

if (-not (Test-Path -LiteralPath $source)) {
    Write-Host "[同步] 找不到技能本体：$source"
    exit 1
}

$targets = @(Get-ChildItem -LiteralPath $pluginRoot -Directory |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'AGENTS.md') } |
    Sort-Object Name)

if ($targets.Count -eq 0) {
    Write-Host "[同步] $pluginRoot 下没有带 AGENTS.md 的插件。"
    exit 1
}

if ($Check) {
    $reference = Get-SkillManifest -Path $source
    $drift = 0
    Write-Host "[校验] 以主项目副本为基准，共 $($reference.Count) 个文件。"

    foreach ($plugin in $targets) {
        $target = Join-Path $plugin.FullName '.agents/skills/impeccable'
        if (-not (Test-Path -LiteralPath $target)) {
            Write-Host "[校验] $($plugin.Name)：缺少技能本体。"
            $drift++
            continue
        }

        $diff = Compare-SkillManifest -Reference $reference -Target (Get-SkillManifest -Path $target)
        if ($diff.Missing.Count + $diff.Extra.Count + $diff.Changed.Count -eq 0) {
            Write-Host "[校验] $($plugin.Name)：一致。"
            continue
        }

        $drift++
        Write-Host "[校验] $($plugin.Name)：缺少 $($diff.Missing.Count) 个，多出 $($diff.Extra.Count) 个，内容不同 $($diff.Changed.Count) 个。"
        foreach ($item in $diff.Missing) { Write-Host "         缺少 $item" }
        foreach ($item in $diff.Extra) { Write-Host "         多出 $item" }
        foreach ($item in $diff.Changed) { Write-Host "         不同 $item" }
    }

    if ($drift -gt 0) {
        Write-Host "[校验] $drift 个插件与主项目副本不一致，运行本脚本可覆盖同步。"
        exit 10
    }

    Write-Host '[校验] 全部插件与主项目副本一致。'
    exit 0
}

$synced = 0
foreach ($plugin in $targets) {
    $target = Join-Path $plugin.FullName '.agents/skills/impeccable'
    New-Item -ItemType Directory -Path $target -Force | Out-Null

    $output = & robocopy $source $target /MIR /NFL /NDL /NJH /NJS /NP /R:1 /W:1
    $code = $LASTEXITCODE
    if ($code -ge 8) {
        Write-Host "[同步] $($plugin.Name)：复制失败，robocopy 退出码 $code。"
        $output | ForEach-Object { if ($_ -match '\S') { Write-Host "         $_" } }
        exit 1
    }

    $synced++
    Write-Host "[同步] $($plugin.Name)：已同步。"
}

Write-Host "[同步] 完成，$synced 个插件已与主项目副本一致。"
exit 0
