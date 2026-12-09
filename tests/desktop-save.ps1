# Run on Windows with .NET Framework, using only this run's temporary files.
$ErrorActionPreference = 'Stop'
$writer = Get-Content -Raw -Encoding utf8 -LiteralPath (Join-Path $PSScriptRoot '../desktop/SaveWorkbook.cs')
Add-Type -TypeDefinition ($writer + @'

public static class SaveWorkbookFixture
{
    public static void Write(string path, byte[] bytes, bool replace)
    {
        SaveWorkbook.Write(path, bytes, replace);
    }
}
'@)

$folder = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString('N')))
$target = Join-Path $folder.FullName '查寝全表.xlsx'
try {
    [SaveWorkbookFixture]::Write($target, [byte[]](1,2,3), $false)
    if (([IO.File]::ReadAllBytes($target) -join ',') -ne '1,2,3') { throw 'New workbook differs.' }
    [SaveWorkbookFixture]::Write($target, [byte[]](4,5), $true)
    if (([IO.File]::ReadAllBytes($target) -join ',') -ne '4,5') { throw 'Replacement workbook differs.' }

    $failure = $false
    try { [SaveWorkbookFixture]::Write($target, [byte[]](6), $false) } catch [System.IO.IOException] { $failure = $true }
    if (-not $failure) { throw 'Unexpected overwrite without confirmation.' }

    $lock = [IO.File]::Open($target, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
    try {
        $failure = $false
        try { [SaveWorkbookFixture]::Write($target, [byte[]](7), $true) } catch [System.IO.IOException] { $failure = $true }
        if (-not $failure) { throw 'Locked workbook was replaced.' }
    } finally { $lock.Dispose() }
    if (([IO.File]::ReadAllBytes($target) -join ',') -ne '4,5') { throw 'Existing workbook was damaged.' }
    if (@(Get-ChildItem -Force -LiteralPath $folder.FullName).Count -ne 1) { throw 'Temporary file was left behind.' }
    Write-Output 'Desktop save passed: create, replace, competing file, locked file, cleanup.'
} finally {
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target }
    [IO.Directory]::Delete($folder.FullName)
}
