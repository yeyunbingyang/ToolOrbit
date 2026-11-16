$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$lock = $null
$code = 1
try {
    . (Join-Path $PSScriptRoot 'ProjectActions.ps1')
    $runtime = Join-Path $projectRoot '.runtime'
    [void][IO.Directory]::CreateDirectory($runtime)
    $lockPath = Join-Path $runtime 'install.lock'
    $deadline = [DateTime]::UtcNow.AddMinutes(15)
    while ($null -eq $lock) {
        try {
            $lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
        } catch [IO.IOException] {
            if (($_.Exception.GetBaseException().HResult -band 0xffff) -in @(32, 33)) {
                if ([DateTime]::UtcNow -ge $deadline) { throw '等待其他环境安装操作超时。' }
                Start-Sleep -Milliseconds 500
            } else { throw }
        }
    }
    $code = Test-ProjectEnvironment
    if ($code -eq 10) {
        Install-ProjectEnvironment
        $code = 0
    }
} catch {
    Write-Error $_ -ErrorAction Continue
    $code = 1
} finally {
    if ($null -ne $lock) { $lock.Dispose() }
}
exit $code
