# Turn the generated illustrations into the files the app ships.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File flatten.ps1 `
#       -Src <folder of .webp> -Dst <folder for .jpg>
#
# The model returns lossless WebP with a transparent background: beautiful, and
# about 490 KB each, which is 41 MB over the catalogue -- half again the size of
# the whole APK. There is no lossy-with-alpha encoder on this machine (no
# cwebp, no ImageMagick, no Pillow), so the transparency is spent rather than
# carried: each figure is composited onto Kinetic's card colour once, here, and
# shipped as a JPEG at about 42 KB. That is 3.5 MB for the set.
#
# The cost of that trade is that the pictures are no longer background-agnostic.
# They are only correct on #17171A, so whatever renders them must sit on exactly
# that colour -- see Colors.surfaceAlt in src/theme.js. If the card colour ever
# changes, these have to be regenerated from the .webp originals, which is why
# the originals are worth keeping outside the app bundle.
param(
  [Parameter(Mandatory=$true)][string]$Src,
  [Parameter(Mandatory=$true)][string]$Dst,
  [int]$Width = 768,
  [int]$Quality = 90,
  [string]$Background = '17171A'
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore, WindowsBase, PresentationFramework

if (-not (Test-Path $Dst)) { New-Item -ItemType Directory -Path $Dst | Out-Null }
$r = [Convert]::ToByte($Background.Substring(0,2),16)
$g = [Convert]::ToByte($Background.Substring(2,2),16)
$b = [Convert]::ToByte($Background.Substring(4,2),16)
$brush = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.Color]::FromRgb($r,$g,$b))

$total = 0; $n = 0
foreach ($file in Get-ChildItem -Path $Src -Filter *.webp | Sort-Object Name) {
  $stream = [System.IO.File]::OpenRead($file.FullName)
  try {
    # PreservePixelFormat keeps the Bgra32 alpha channel; WIC on Windows 11
    # decodes WebP natively, which is the only reason this works without a
    # third-party codec.
    $frame = ([System.Windows.Media.Imaging.BitmapDecoder]::Create(
                $stream,'PreservePixelFormat','OnLoad')).Frames[0]
    $h = [int][Math]::Round($frame.PixelHeight * $Width / $frame.PixelWidth)

    $visual = New-Object System.Windows.Media.DrawingVisual
    $dc = $visual.RenderOpen()
    $dc.DrawRectangle($brush, $null, (New-Object System.Windows.Rect(0,0,$Width,$h)))
    $dc.DrawImage($frame, (New-Object System.Windows.Rect(0,0,$Width,$h)))
    $dc.Close()

    $rtb = New-Object System.Windows.Media.Imaging.RenderTargetBitmap($Width,$h,96,96,'Pbgra32')
    $rtb.Render($visual)

    $enc = New-Object System.Windows.Media.Imaging.JpegBitmapEncoder
    $enc.QualityLevel = $Quality
    $enc.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($rtb))
    $out = Join-Path $Dst ($file.BaseName + '.jpg')
    $fs = [System.IO.File]::Create($out)
    try { $enc.Save($fs) } finally { $fs.Close() }

    $kb = (Get-Item $out).Length / 1KB
    $total += $kb; $n++
    "{0,-30} {1,5:N0} KB" -f $file.BaseName, $kb
  } finally { $stream.Close() }
}
""
"{0} image(s), {1:N0} KB total, {2:N0} KB average" -f $n, $total, ($(if ($n) { $total/$n } else { 0 }))
