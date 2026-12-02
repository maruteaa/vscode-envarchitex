param(
  [Parameter(Mandatory = $true)][string]$ResultsJsonPath,
  [Parameter(Mandatory = $true)][string]$OutputPngPath
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$data = Get-Content -Raw -Path $ResultsJsonPath | ConvertFrom-Json

$width = 3600
$height = 1650
$bmp = New-Object System.Drawing.Bitmap($width, $height)
$bmp.SetResolution(300, 300)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
$g.Clear([System.Drawing.Color]::White)

# Fonts & Brushes
$fontFamily = 'Segoe UI'
$titleFont = New-Object System.Drawing.Font($fontFamily, 28, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$subTitleFont = New-Object System.Drawing.Font($fontFamily, 18, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$panelTitleFont = New-Object System.Drawing.Font($fontFamily, 22, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$axisTitleFont = New-Object System.Drawing.Font($fontFamily, 18, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$tickFont = New-Object System.Drawing.Font($fontFamily, 15, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$labelFont = New-Object System.Drawing.Font($fontFamily, 14, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$legendFont = New-Object System.Drawing.Font($fontFamily, 16, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)

$brushBlack = [System.Drawing.Brushes]::Black
$brushDark = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(30, 41, 59))
$brushMuted = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(100, 116, 139))

$colCold = [System.Drawing.Color]::FromArgb(220, 38, 38)    # Red
$colWarm = [System.Drawing.Color]::FromArgb(37, 99, 235)    # Blue
$colCache = [System.Drawing.Color]::FromArgb(5, 150, 105)   # Emerald
$colFit = [System.Drawing.Color]::FromArgb(107, 114, 128)   # Slate
$colNfr = [System.Drawing.Color]::FromArgb(217, 119, 6)     # Amber

$penAxis = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(51, 65, 85), 2.5)
$penGrid = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(226, 232, 240), 1.5)
$penCold = New-Object System.Drawing.Pen($colCold, 4.0)
$penWarm = New-Object System.Drawing.Pen($colWarm, 4.0)
$penCache = New-Object System.Drawing.Pen($colCache, 4.0)
$penFit = New-Object System.Drawing.Pen($colFit, 3.0)
$penFit.DashStyle = [System.Drawing.Drawing2D.DashStyle]::Dash
$penNfr = New-Object System.Drawing.Pen($colNfr, 2.5)
$penNfr.DashStyle = [System.Drawing.Drawing2D.DashStyle]::Dash

$brushCold = New-Object System.Drawing.SolidBrush($colCold)
$brushWarm = New-Object System.Drawing.SolidBrush($colWarm)
$brushCache = New-Object System.Drawing.SolidBrush($colCache)
$brushNfr = New-Object System.Drawing.SolidBrush($colNfr)

function Draw-CenteredString($graphics, [string]$text, $font, $brush, [float]$cx, [float]$cy) {
  $sz = $graphics.MeasureString($text, $font)
  $graphics.DrawString($text, $font, $brush, $cx - ($sz.Width / 2), $cy - ($sz.Height / 2))
}

# Header
Draw-CenteredString $g "Figure 4.10: EnvArchitex Tree-sitter Parsing & Cache Performance (n = 10 iterations)" $titleFont $brushDark ($width / 2) 45
Draw-CenteredString $g ("CPU: " + $data.metadata.cpuModel + " | Node " + $data.metadata.nodeVersion + " | web-tree-sitter " + $data.metadata.webTreeSitterVersion) $subTitleFont $brushMuted ($width / 2) 82

# ================= PANEL A: Log10 Latency =================
$pAx = 190
$pAy = 180
$pAw = 1480
$pAh = 1230

Draw-CenteredString $g "Panel A: Cold vs. Warm Full Parse vs. Cached Hit (Log Scale)" $panelTitleFont $brushDark ($pAx + $pAw / 2) 140

$logMin = -3.0 # 0.001 ms
$logMax = 4.0  # 10,000 ms
function Map-LogY([double]$ms) {
  $clamped = [Math]::Max(0.001, $ms)
  $lv = [Math]::Log10($clamped)
  $norm = ($lv - $logMin) / ($logMax - $logMin)
  return [float]($pAy + $pAh - ($norm * $pAh))
}

$xCats = @('10', '100', '1k', '10k', '100k', 'Cached 1k', 'Cached 10k')
function Map-CatX([int]$idx) {
  $step = $pAw / ($xCats.Count + 1)
  return [float]($pAx + ($idx + 1) * $step)
}

# Gridlines Y
for ($exp = -3; $exp -le 4; $exp++) {
  $val = [Math]::Pow(10, $exp)
  $yy = Map-LogY $val
  $g.DrawLine($penGrid, $pAx, $yy, $pAx + $pAw, $yy)
  $lbl = if ($val -ge 1) { [string][int]$val } else { [string]$val }
  $sz = $g.MeasureString($lbl, $tickFont)
  $g.DrawString($lbl, $tickFont, $brushDark, $pAx - $sz.Width - 14, $yy - ($sz.Height / 2))
}

# Gridlines X
for ($i = 0; $i -lt $xCats.Count; $i++) {
  $xx = Map-CatX $i
  $g.DrawLine($penGrid, $xx, $pAy, $xx, $pAy + $pAh)
  Draw-CenteredString $g $xCats[$i] $tickFont $brushDark $xx ($pAy + $pAh + 28)
}

# Axes
$g.DrawLine($penAxis, $pAx, $pAy, $pAx, $pAy + $pAh)
$g.DrawLine($penAxis, $pAx, $pAy + $pAh, $pAx + $pAw, $pAy + $pAh)

# NFR-02 Threshold Lines
$y200 = Map-LogY 200
$g.DrawLine($penNfr, $pAx, $y200, $pAx + $pAw, $y200)
$g.DrawString("NFR-02 Warm 1k Limit (200 ms)", $labelFont, $brushNfr, $pAx + 18, $y200 - 24)

$y50 = Map-LogY 50
$g.DrawLine($penNfr, $pAx, $y50, $pAx + $pAw, $y50)
$g.DrawString("NFR-02 Cached Limit (50 ms)", $labelFont, $brushNfr, $pAx + 18, $y50 - 24)

# Cold Parse series (indices 0..4)
$coldPts = @()
$coldHi = @()
for ($i = 0; $i -lt 5; $i++) {
  $c = $data.coldParse[$i]
  $xx = Map-CatX $i
  $yy = Map-LogY $c.totalCold.mean
  $coldPts += New-Object System.Drawing.PointF($xx, $yy)

  $yLo = Map-LogY ([Math]::Max(0.001, $c.totalCold.mean - $c.totalCold.stdDev))
  $yHi = Map-LogY ($c.totalCold.mean + $c.totalCold.stdDev)
  $coldHi += $yHi
  $g.DrawLine($penCold, $xx, $yLo, $xx, $yHi)
  $g.DrawLine($penCold, $xx - 8, $yLo, $xx + 8, $yLo)
  $g.DrawLine($penCold, $xx - 8, $yHi, $xx + 8, $yHi)
}
$g.DrawLines($penCold, $coldPts)
for ($i = 0; $i -lt 5; $i++) {
  $pt = $coldPts[$i]
  $g.FillEllipse($brushCold, $pt.X - 8, $pt.Y - 8, 16, 16)
  $lbl = "{0:N1} ms" -f $data.coldParse[$i].totalCold.mean
  Draw-CenteredString $g $lbl $labelFont $brushCold $pt.X ($coldHi[$i] - 18)
}

# Warm Full Parse series (indices 0..4)
$warmTs = @($data.warmFullParse | Where-Object { $_.languageId -eq 'typescript' })
$warmPts = @()
$warmLo = @()
for ($i = 0; $i -lt 5; $i++) {
  $w = $warmTs[$i]
  $xx = Map-CatX $i
  $yy = Map-LogY $w.stats.mean
  $warmPts += New-Object System.Drawing.PointF($xx, $yy)

  $yLo = Map-LogY ([Math]::Max(0.001, $w.stats.mean - $w.stats.stdDev))
  $yHi = Map-LogY ($w.stats.mean + $w.stats.stdDev)
  $warmLo += $yLo
  $g.DrawLine($penWarm, $xx, $yLo, $xx, $yHi)
  $g.DrawLine($penWarm, $xx - 8, $yLo, $xx + 8, $yLo)
  $g.DrawLine($penWarm, $xx - 8, $yHi, $xx + 8, $yHi)
}
$g.DrawLines($penWarm, $warmPts)
for ($i = 0; $i -lt 5; $i++) {
  $pt = $warmPts[$i]
  $g.FillEllipse($brushWarm, $pt.X - 8, $pt.Y - 8, 16, 16)
  $lbl = "{0:N2} ms" -f $warmTs[$i].stats.mean
  Draw-CenteredString $g $lbl $labelFont $brushWarm $pt.X ($warmLo[$i] + 18)
}

# Cached Hit series (indices 5..6)
$cachePts = @()
$cacheHi = @()
for ($i = 0; $i -lt $data.cachedScanHit.Count; $i++) {
  $ch = $data.cachedScanHit[$i]
  $xx = Map-CatX (5 + $i)
  $yy = Map-LogY $ch.individualHits10.mean
  $cachePts += New-Object System.Drawing.PointF($xx, $yy)

  $yLo = Map-LogY ([Math]::Max(0.001, $ch.individualHits10.mean - $ch.individualHits10.stdDev))
  $yHi = Map-LogY ($ch.individualHits10.mean + $ch.individualHits10.stdDev)
  $cacheHi += $yHi
  $g.DrawLine($penCache, $xx, $yLo, $xx, $yHi)
  $g.DrawLine($penCache, $xx - 8, $yLo, $xx + 8, $yLo)
  $g.DrawLine($penCache, $xx - 8, $yHi, $xx + 8, $yHi)
}
if ($cachePts.Count -ge 2) {
  $g.DrawLines($penCache, $cachePts)
}
for ($i = 0; $i -lt $cachePts.Count; $i++) {
  $pt = $cachePts[$i]
  $g.FillRectangle($brushCache, $pt.X - 8, $pt.Y - 8, 16, 16)
  $lbl = "{0:N3} ms" -f $data.cachedScanHit[$i].individualHits10.mean
  Draw-CenteredString $g $lbl $labelFont $brushCache $pt.X ($cacheHi[$i] - 18)
}

# Panel A Axis Titles
Draw-CenteredString $g "File Size / Mode" $axisTitleFont $brushDark ($pAx + $pAw / 2) ($pAy + $pAh + 75)
$stateA = $g.Save()
$g.TranslateTransform(55, $pAy + $pAh / 2)
$g.RotateTransform(-90)
Draw-CenteredString $g "Latency (ms, log10 scale)" $axisTitleFont $brushDark 0 0
$g.Restore($stateA)

# Legend Panel A
$legX = $pAx + 30
$legY = $pAy + 22
$g.FillRectangle([System.Drawing.Brushes]::WhiteSmoke, $legX, $legY, 440, 128)
$g.DrawRectangle($penGrid, $legX, $legY, 440, 128)
$g.DrawLine($penCold, $legX + 18, $legY + 28, $legX + 58, $legY + 28)
$g.FillEllipse($brushCold, $legX + 32, $legY + 22, 12, 12)
$g.DrawString("Cold Parse (Init + Grammar + Scan)", $legendFont, $brushDark, $legX + 70, $legY + 17)

$g.DrawLine($penWarm, $legX + 18, $legY + 64, $legX + 58, $legY + 64)
$g.FillEllipse($brushWarm, $legX + 32, $legY + 58, 12, 12)
$g.DrawString("Warm Full Parse (Stateless)", $legendFont, $brushDark, $legX + 70, $legY + 53)

$g.DrawLine($penCache, $legX + 18, $legY + 100, $legX + 58, $legY + 100)
$g.FillRectangle($brushCache, $legX + 32, $legY + 94, 12, 12)
$g.DrawString("Cached Scan Hit (LRU Cache)", $legendFont, $brushDark, $legX + 70, $legY + 90)

# ================= PANEL B: Linear O(n) Scaling =================
$pBx = 1950
$pBy = 180
$pBw = 1480
$pBh = 1230

Draw-CenteredString $g "Panel B: Warm Full Parse O(n) Linear Scaling (10 - 100k LOC)" $panelTitleFont $brushDark ($pBx + $pBw / 2) 140

$maxWarm = ($warmTs | ForEach-Object { $_.stats.mean + $_.stats.stdDev } | Measure-Object -Maximum).Maximum
$yMaxB = [Math]::Ceiling(($maxWarm * 1.15) / 50.0) * 50.0
if ($yMaxB -lt 100) { $yMaxB = 100.0 }
$xMaxB = 105000.0

function Map-LinX([double]$lines) {
  return [float]($pBx + ($lines / $xMaxB) * $pBw)
}
function Map-LinY([double]$ms) {
  return [float]($pBy + $pBh - ($ms / $yMaxB) * $pBh)
}

# Gridlines Y
$yTicks = 5
for ($i = 0; $i -le $yTicks; $i++) {
  $val = ($yMaxB / $yTicks) * $i
  $yy = Map-LinY $val
  $g.DrawLine($penGrid, $pBx, $yy, $pBx + $pBw, $yy)
  $lbl = "{0:N0}" -f $val
  $sz = $g.MeasureString($lbl, $tickFont)
  $g.DrawString($lbl, $tickFont, $brushDark, $pBx - $sz.Width - 14, $yy - ($sz.Height / 2))
}

# Gridlines X
foreach ($loc in @(0, 20000, 40000, 60000, 80000, 100000)) {
  $xx = Map-LinX $loc
  $g.DrawLine($penGrid, $xx, $pBy, $xx, $pBy + $pBh)
  $lbl = if ($loc -eq 0) { "0" } else { "{0}k" -f ($loc / 1000) }
  Draw-CenteredString $g $lbl $tickFont $brushDark $xx ($pBy + $pBh + 28)
}

$g.DrawLine($penAxis, $pBx, $pBy, $pBx, $pBy + $pBh)
$g.DrawLine($penAxis, $pBx, $pBy + $pBh, $pBx + $pBw, $pBy + $pBh)

# Linear regression y = m*x + b
$xs = $warmTs | ForEach-Object { [double]$_.lines }
$ys = $warmTs | ForEach-Object { [double]$_.stats.mean }
$n = $xs.Count
$meanX = ($xs | Measure-Object -Average).Average
$meanY = ($ys | Measure-Object -Average).Average
$num = 0.0; $den = 0.0
for ($i = 0; $i -lt $n; $i++) {
  $num += ($xs[$i] - $meanX) * ($ys[$i] - $meanY)
  $den += ($xs[$i] - $meanX) * ($xs[$i] - $meanX)
}
$slope = $num / $den
$intercept = $meanY - $slope * $meanX
$ssTot = 0.0; $ssRes = 0.0
for ($i = 0; $i -lt $n; $i++) {
  $pred = $slope * $xs[$i] + $intercept
  $ssTot += ($ys[$i] - $meanY) * ($ys[$i] - $meanY)
  $ssRes += ($ys[$i] - $pred) * ($ys[$i] - $pred)
}
$r2 = 1.0 - ($ssRes / $ssTot)

$g.DrawLine($penFit, (Map-LinX 0), (Map-LinY ([Math]::Max(0, $intercept))), (Map-LinX 100000), (Map-LinY ($slope * 100000 + $intercept)))

$linPts = @()
for ($i = 0; $i -lt $n; $i++) {
  $w = $warmTs[$i]
  $xx = Map-LinX $w.lines
  $yy = Map-LinY $w.stats.mean
  $linPts += New-Object System.Drawing.PointF($xx, $yy)

  $yLo = Map-LinY ([Math]::Max(0, $w.stats.mean - $w.stats.stdDev))
  $yHi = Map-LinY ($w.stats.mean + $w.stats.stdDev)
  $g.DrawLine($penWarm, $xx, $yLo, $xx, $yHi)
  $g.DrawLine($penWarm, $xx - 8, $yLo, $xx + 8, $yLo)
  $g.DrawLine($penWarm, $xx - 8, $yHi, $xx + 8, $yHi)
}
$g.DrawLines($penWarm, $linPts)
for ($i = 0; $i -lt $n; $i++) {
  $pt = $linPts[$i]
  $g.FillEllipse($brushWarm, $pt.X - 8, $pt.Y - 8, 16, 16)
  if ($warmTs[$i].lines -ge 1000) {
    $lbl = "{0}k: {1:N1} ms" -f ([int]($warmTs[$i].lines / 1000)), $warmTs[$i].stats.mean
    if ($warmTs[$i].lines -eq 100000) {
      Draw-CenteredString $g $lbl $labelFont $brushWarm ($pt.X - 85) ($pt.Y - 20)
    } elseif ($warmTs[$i].lines -eq 10000) {
      Draw-CenteredString $g $lbl $labelFont $brushWarm ($pt.X - 40) ($pt.Y - 34)
    } else {
      Draw-CenteredString $g $lbl $labelFont $brushWarm ($pt.X + 55) ($pt.Y - 18)
    }
  }
}

# Regression badge
$badgeX = $pBx + 30
$badgeY = $pBy + 22
$g.FillRectangle([System.Drawing.Brushes]::WhiteSmoke, $badgeX, $badgeY, 450, 96)
$g.DrawRectangle($penGrid, $badgeX, $badgeY, 450, 96)
$g.DrawString(("Linear Fit: y = {0:N2} ms / 1k LOC + {1:N2}" -f ($slope * 1000), $intercept), $legendFont, $brushDark, $badgeX + 16, $badgeY + 18)
$g.DrawString(("R^2 = {0:N5} (Confirms O(n) scaling)" -f $r2), $legendFont, $brushWarm, $badgeX + 16, $badgeY + 52)

Draw-CenteredString $g "Source File Size (Lines of Code)" $axisTitleFont $brushDark ($pBx + $pBw / 2) ($pBy + $pBh + 75)
$stateB = $g.Save()
$g.TranslateTransform(1815, $pBy + $pBh / 2)
$g.RotateTransform(-90)
Draw-CenteredString $g "Warm Parse Latency (ms, linear)" $axisTitleFont $brushDark 0 0
$g.Restore($stateB)

$bmp.Save($OutputPngPath, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
Write-Host "[renderPng] Saved 300-DPI PNG to $OutputPngPath"
