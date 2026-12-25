param([string]$ArchivePath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$outputDir = Join-Path $project 'dist'
[void][IO.Directory]::CreateDirectory($outputDir)
$archive = if ($ArchivePath) { [IO.Path]::GetFullPath($ArchivePath) } else { Join-Path $outputDir 'hedian-local.zip' }
$tmp = Join-Path $outputDir ("hedian-" + [guid]::NewGuid() + '.tmp')
$files = [Collections.Generic.List[string]]::new()
$roots = @(
    'apps/api/src',
    'apps/api/scripts',
    'apps/api/test',
    'apps/web/src',
    'apps/web/scripts',
    'apps/web/test',
    'packages/contracts/src',
    'packages/spatial-core/src',
    'packages/spatial-core/test',
    'skills/hedian-local',
    'scripts'
)
foreach ($root in $roots) {
    $rootPath = Join-Path $project $root
    if (!(Test-Path -LiteralPath $rootPath)) { continue }
    foreach ($file in (Get-ChildItem -LiteralPath $rootPath -File -Recurse)) {
        $allowedExts = @('.ts','.tsx','.mjs','.css','.sql','.md','.ps1','.py')
        if ($root -eq 'apps/api/src') { $allowedExts += '.json' }
        if ($file.Extension -in $allowedExts) {
            $files.Add($file.FullName.Substring($project.Length+1).Replace('\','/'))
        }
    }
}
$explicitFiles = @(
    'README.md',
    'LICENSE',
    'Start-Hedian.cmd',
    '.gitignore',
    '.env.example',
    '.dockerignore',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'tsconfig.base.json',
    'Dockerfile',
    'docker-compose.yml',
    'docker-compose.prod.yml',
    'deploy/Caddyfile.http',
    'deploy/Caddyfile.https',
    'deploy/Caddyfile.ip-https',
    'data/.gitkeep',
    'apps/api/package.json',
    'apps/api/tsconfig.json',
    'apps/api/tsconfig.build.json',
    'apps/web/package.json',
    'apps/web/tsconfig.json',
    'apps/web/vite.config.ts',
    'apps/web/index.html',
    'apps/web/public/favicon.svg',
    'apps/web/public/favicon.ico',
    'apps/web/public/og-cover.png',
    'apps/web/src/features/story/city-poster.jpg',
    'packages/contracts/package.json',
    'packages/contracts/tsconfig.json',
    'packages/contracts/README.md',
    'packages/spatial-core/package.json',
    'packages/spatial-core/tsconfig.json',
    'docs/chengdu-run.json',
    'docs/真实试用与跨设备彩排_2026-12-23.md',
    'docs/比赛最终彩排手册_V9.2.md',
    'docs/v9-demo.md',
    'docs/HeDian-AI-V9.2-Proposal.md',
    'docs/chief-defense-playbook-v92.md',
    'docs/submission-checklist-v92.md',
    'docs/TEST_AND_AUDIT_REPORT.md',
    'docs/v7-trials.json',
    'docs/local-acceptance.md',
    'docs/local-optimization-plan.md',
    'docs/HeDian-AI-V2-Proposal.md',
    'docs/demo-recording-script.md',
    'docs/chief-defense-playbook.md',
    'docs/architecture-spec.md',
    'docs/qianyu-openapi-verified.md',
    'docs/v2.1-upgrade-plan.md'
)
foreach ($name in $explicitFiles) {
    if (Test-Path -LiteralPath (Join-Path $project $name)) {
        $files.Add($name)
    }
}
foreach ($file in (Get-ChildItem -LiteralPath (Join-Path $project 'docs') -Filter '*.docx' -File -ErrorAction SilentlyContinue)) {
    if (!$file.Name.StartsWith('~')) { $files.Add('docs/'+$file.Name) }
}
foreach ($file in (Get-ChildItem -LiteralPath (Join-Path $project 'docs') -Filter '*.pdf' -File -ErrorAction SilentlyContinue)) {
    if (!$file.Name.StartsWith('~')) { $files.Add('docs/'+$file.Name) }
}
if (Test-Path -LiteralPath (Join-Path $project 'docs/screenshots')) {
    foreach ($file in (Get-ChildItem -LiteralPath (Join-Path $project 'docs/screenshots') -File -Filter '*.png')) {
        $files.Add('docs/screenshots/'+$file.Name)
    }
}
if (Test-Path -LiteralPath (Join-Path $project 'docs/charts')) {
    foreach ($file in (Get-ChildItem -LiteralPath (Join-Path $project 'docs/charts') -File -Filter 'chart-*.png')) {
        $files.Add('docs/charts/'+$file.Name)
    }
}
$files.Remove('deploy/hedian-seed.db') | Out-Null

$secrets = @()
$localEnv = Join-Path $project '.env'
if (Test-Path -LiteralPath $localEnv) {
    foreach ($line in (Get-Content -LiteralPath $localEnv -Encoding utf8)) {
        if ($line -match '^\s*(?:AMAP_.*(?:KEY|CODE)|QIANYU_API_KEY|LLM_API_KEY)\s*=\s*(.+)$') {
            $secret = $Matches[1].Trim().Trim('"').Trim("'")
            if ($secret.Length -ge 8) { $secrets += $secret }
        }
    }
}
function Inspect-Text([string]$name,[string]$content) {
    foreach ($secret in $secrets) { if ($content.Contains($secret)) { throw "Credential match in $name" } }
    if ($content -match '(?i)(?:polymericId=mcp_[a-z0-9_-]{12,}|(?:[?&]token|#seat)=[a-z0-9_-]{20,}|hd_room_[a-z0-9-]+=[a-z0-9_-]{20,})') { throw "Session material in $name" }
}

$uniqueFiles = @($files | Sort-Object -Unique)
try {
    $zip = [IO.Compression.ZipFile]::Open($tmp,'Create')
    try {
        foreach ($name in $uniqueFiles) {
            $path = Join-Path $project $name
            if ($name.EndsWith('.docx')) {
                $doc = [IO.Compression.ZipFile]::OpenRead($path)
                try {
                    foreach ($entry in $doc.Entries) {
                        if ($entry.FullName -match '\.(xml|rels)$') {
                            $reader = [IO.StreamReader]::new($entry.Open())
                            try { Inspect-Text $name $reader.ReadToEnd() } finally { $reader.Dispose() }
                        }
                    }
                } finally { $doc.Dispose() }
            } elseif ($name -notmatch '\.(jpg|png|pdf|ico)$') {
                Inspect-Text $name ([IO.File]::ReadAllText($path))
            }
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$path,$name)
        }
    } finally { $zip.Dispose() }
    $verify = [IO.Compression.ZipFile]::OpenRead($tmp)
    try {
        if ($verify.Entries.Count -ne $uniqueFiles.Count) { throw "Unexpected archive contents: $($verify.Entries.Count) vs $($uniqueFiles.Count)" }
        foreach ($required in @('Start-Hedian.cmd','apps/api/scripts/eval-sample.ts','apps/api/scripts/eval-summary.ts','apps/web/scripts/extract-beijing1.mjs','apps/web/src/features/story/city-poster.jpg','docs/chengdu-run.json','docs/v7-trials.json','docs/v9-demo.md','docs/HeDian-AI-V9.2-Proposal.md','docs/chief-defense-playbook-v92.md','docs/submission-checklist-v92.md','skills/hedian-local/SKILL.md')) {
            if (!$verify.GetEntry($required)) { throw "Missing archive file: $required" }
        }
        foreach ($entry in $verify.Entries) {
            if ($entry.FullName -match '(^|/)(node_modules|dist|\.git|\.env)(/|$)|\.(db|sqlite|log)(-|$)') { throw "Unexpected file $($entry.FullName)" }
        }
    } finally { $verify.Dispose() }
    [IO.File]::Copy($tmp,$archive,$true)
    Get-FileHash -LiteralPath $archive -Algorithm SHA256 | Select-Object Hash,Path
} finally {
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp }
}
