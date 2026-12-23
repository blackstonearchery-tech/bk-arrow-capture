param(
  [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

function New-ColorFromHex([string]$Hex, [int]$Alpha = 255) {
  $clean = $Hex.TrimStart('#')
  $r = [Convert]::ToInt32($clean.Substring(0, 2), 16)
  $g = [Convert]::ToInt32($clean.Substring(2, 2), 16)
  $b = [Convert]::ToInt32($clean.Substring(4, 2), 16)
  return [System.Drawing.Color]::FromArgb($Alpha, $r, $g, $b)
}

function Convert-Point([double]$X, [double]$Y, [double]$Size) {
  $s = $Size / 100.0
  return [System.Drawing.PointF]::new([float]($X * $s), [float]($Y * $s))
}

function New-PolygonPath([double[]]$Coords, [double]$Size) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $pts = New-Object 'System.Drawing.PointF[]' ($Coords.Length / 2)
  for ($i = 0; $i -lt $Coords.Length; $i += 2) {
    $pts[$i / 2] = Convert-Point $Coords[$i] $Coords[$i + 1] $Size
  }
  $path.AddPolygon($pts)
  return $path
}

function Test-FloGreenPixel([System.Drawing.Color]$Color) {
  return ($Color.G -ge 150) -and (($Color.G - $Color.R) -ge 45) -and (($Color.G - $Color.B) -ge 45)
}

function Get-HexagonClipBitmap([System.Drawing.Bitmap]$Src) {
  $w = $Src.Width
  $h = $Src.Height
  $cx = [int]($w / 2)
  $cy = [int]($h / 2)

  # Detect outer flo-green hexagon bounds along center axes
  $topY = -1
  for ($y = 0; $y -lt $cy; $y++) {
    if (Test-FloGreenPixel ($Src.GetPixel($cx, $y))) { $topY = $y; break }
  }
  $botY = -1
  for ($y = $h - 1; $y -gt $cy; $y--) {
    if (Test-FloGreenPixel ($Src.GetPixel($cx, $y))) { $botY = $y; break }
  }
  $leftX = -1
  for ($x = 0; $x -lt $cx; $x++) {
    if (Test-FloGreenPixel ($Src.GetPixel($x, $cy))) { $leftX = $x; break }
  }
  $rightX = -1
  for ($x = $w - 1; $x -gt $cx; $x--) {
    if (Test-FloGreenPixel ($Src.GetPixel($x, $cy))) { $rightX = $x; break }
  }

  $master = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($master)
  try {
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $useHexClip = ($topY -ge 0 -and $botY -gt $topY -and $leftX -ge 0 -and $rightX -gt $leftX)
    if ($useHexClip) {
      # Detect exact upper-left and lower-left vertical side endpoints just inside left edge
      $probeX = [Math]::Min($w - 1, $leftX + [int]([Math]::Max(8, ($rightX - $leftX) * 0.015)))
      $upperCornerY = -1
      for ($y = 0; $y -lt $cy; $y++) {
        if (Test-FloGreenPixel ($Src.GetPixel($probeX, $y))) { $upperCornerY = $y; break }
      }
      $lowerCornerY = -1
      for ($y = $h - 1; $y -gt $cy; $y--) {
        if (Test-FloGreenPixel ($Src.GetPixel($probeX, $y))) { $lowerCornerY = $y; break }
      }

      if ($upperCornerY -lt 0 -or $lowerCornerY -le $upperCornerY) {
        $hexH = $botY - $topY
        $upperCornerY = [int]($topY + $hexH * 0.25)
        $lowerCornerY = [int]($topY + $hexH * 0.75)
      }

      $pad = [float]([Math]::Max(4, [Math]::Round([Math]::Min($w, $h) * 0.004)))
      $hexPts = [System.Drawing.PointF[]]@(
        [System.Drawing.PointF]::new([float]$cx, [float][Math]::Max(0, $topY - $pad)),
        [System.Drawing.PointF]::new([float][Math]::Min($w, $rightX + $pad), [float][Math]::Max(0, $upperCornerY - ($pad * 0.6))),
        [System.Drawing.PointF]::new([float][Math]::Min($w, $rightX + $pad), [float][Math]::Min($h, $lowerCornerY + ($pad * 0.6))),
        [System.Drawing.PointF]::new([float]$cx, [float][Math]::Min($h, $botY + $pad)),
        [System.Drawing.PointF]::new([float][Math]::Max(0, $leftX - $pad), [float][Math]::Min($h, $lowerCornerY + ($pad * 0.6))),
        [System.Drawing.PointF]::new([float][Math]::Max(0, $leftX - $pad), [float][Math]::Max(0, $upperCornerY - ($pad * 0.6)))
      )

      $clipPath = New-Object System.Drawing.Drawing2D.GraphicsPath
      try {
        $clipPath.AddPolygon($hexPts)
        $g.SetClip($clipPath)
        $g.DrawImage($Src, 0, 0, $w, $h)
        $g.ResetClip()
      } finally {
        $clipPath.Dispose()
      }
      Write-Host "Detected hexagon bounds: top=$topY bot=$botY left=$leftX right=$rightX upper=$upperCornerY lower=$lowerCornerY"
    } else {
      $g.DrawImage($Src, 0, 0, $w, $h)
      Write-Host "Hexagon bounds not detected; using full centered image."
    }
  } finally {
    $g.Dispose()
  }

  return $master
}

function Render-FromClippedMaster(
  [System.Drawing.Bitmap]$Master,
  [int]$Size,
  [double]$PaddingFraction,
  [string]$BackgroundHex,
  [string]$OutPath
) {
  $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  try {
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

      if ([string]::IsNullOrWhiteSpace($BackgroundHex)) {
        $g.Clear([System.Drawing.Color]::Transparent)
      } else {
        $g.Clear((New-ColorFromHex $BackgroundHex))
      }

      $padPx = [float]([Math]::Round($Size * $PaddingFraction))
      $drawSize = [float]($Size - ($padPx * 2))
      $dstRect = [System.Drawing.RectangleF]::new($padPx, $padPx, $drawSize, $drawSize)

      # Center-crop master to square
      $side = [Math]::Min($Master.Width, $Master.Height)
      $sx = [float](($Master.Width - $side) / 2.0)
      $sy = [float](($Master.Height - $side) / 2.0)
      $srcRect = [System.Drawing.RectangleF]::new($sx, $sy, $side, $side)

      $g.DrawImage($Master, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
    } finally {
      $g.Dispose()
    }
    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $bmp.Dispose()
  }
}

function Render-VectorIcon([int]$Size, [string]$BackgroundHex, [string]$OutPath) {
  $s = $Size / 100.0
  $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  try {
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

      if ([string]::IsNullOrWhiteSpace($BackgroundHex)) {
        $g.Clear([System.Drawing.Color]::Transparent)
      } else {
        $g.Clear((New-ColorFromHex $BackgroundHex))
      }

      $floGreen = New-ColorFromHex '#3DF55A'
      $outerHex = New-PolygonPath @(50,6, 88,28, 88,72, 50,94, 12,72, 12,28) $Size
      $hexBrush = New-Object System.Drawing.SolidBrush((New-ColorFromHex '#0D1117'))
      $outerPen = New-Object System.Drawing.Pen($floGreen, [float](4.0 * $s))
      $outerPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Miter
      try {
        $g.FillPath($hexBrush, $outerHex)
        $g.DrawPath($outerPen, $outerHex)
      } finally {
        $hexBrush.Dispose()
        $outerPen.Dispose()
        $outerHex.Dispose()
      }
    } finally {
      $g.Dispose()
    }
    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $bmp.Dispose()
  }
}

$sourceCandidates = @(
  (Join-Path $ProjectRoot 'Capture Flo Green with HEX.png'),
  (Join-Path $ProjectRoot 'Capture Flo Green with HEX.jpg')
)
$sourceFile = $sourceCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

$targets = @(
  @{ Name = 'logo-mark.png';        Size = 256; Padding = 0.03; Bg = '' },
  @{ Name = 'favicon.png';          Size = 64;  Padding = 0.02; Bg = '' },
  @{ Name = 'icon-192.png';         Size = 192; Padding = 0.07; Bg = '#0D1117' },
  @{ Name = 'icon-512.png';         Size = 512; Padding = 0.07; Bg = '#0D1117' },
  @{ Name = 'apple-touch-icon.png'; Size = 180; Padding = 0.06; Bg = '#0D1117' }
)

if ($sourceFile) {
  Write-Output "Loading source logo: $(Split-Path -Leaf $sourceFile)"
  $rawImg = [System.Drawing.Image]::FromFile($sourceFile)
  try {
    $rawBmp = New-Object System.Drawing.Bitmap($rawImg)
    try {
      $master = Get-HexagonClipBitmap -Src $rawBmp
      try {
        foreach ($target in $targets) {
          $outPath = Join-Path $ProjectRoot $target.Name
          Write-Output "Generating $($target.Name) ($($target.Size)x$($target.Size), bg='$($target.Bg)', pad=$($target.Padding))"
          Render-FromClippedMaster -Master $master -Size $target.Size -PaddingFraction $target.Padding -BackgroundHex $target.Bg -OutPath $outPath
        }
      } finally {
        $master.Dispose()
      }
    } finally {
      $rawBmp.Dispose()
    }
  } finally {
    $rawImg.Dispose()
  }
} else {
  Write-Output 'No source logo found; generating minimal vector fallback.'
  foreach ($target in $targets) {
    $outPath = Join-Path $ProjectRoot $target.Name
    Render-VectorIcon -Size $target.Size -BackgroundHex $target.Bg -OutPath $outPath
  }
}
