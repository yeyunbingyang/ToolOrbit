$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'OperationLog.ps1')
. (Join-Path $PSScriptRoot 'ProjectActions.ps1')
Set-PluginOutputEncoding
exit (Stop-ProjectStartupBlockers)
