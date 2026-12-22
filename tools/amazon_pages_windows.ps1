# Replaced by price_monitor_windows.ps1, which installs the same "TRI Amazon.es" task together with the other
# shops. This file only forwards to it: the old version replaced that task with one that lacked its settings
# (verified connection, no changes to tables or access rules from the PC).
param([switch]$SkipTest)
& (Join-Path $PSScriptRoot "price_monitor_windows.ps1") -SkipTest:$SkipTest
