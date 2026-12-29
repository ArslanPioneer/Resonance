Add-Type -AssemblyName System.Drawing
$assets=Join-Path (Split-Path -Parent $PSScriptRoot) 'ios\App\App\Assets.xcassets'
function Write-BrandIcon([int]$size,[int]$scale,[string]$file,[bool]$splash) {
 $im = [Drawing.Bitmap]::new($size,$size,[Drawing.Imaging.PixelFormat]::Format24bppRgb)
 $g=[Drawing.Graphics]::FromImage($im)
 $g.SmoothingMode='AntiAlias'
 $paper=[Drawing.ColorTranslator]::FromHtml('#f8f7f2')
 $ink=[Drawing.ColorTranslator]::FromHtml('#262723')
 $accent=[Drawing.ColorTranslator]::FromHtml('#ffac76')
 $g.Clear($(if($splash){$paper}else{$ink}))
 $g.TranslateTransform($size/2,$size/2)
 $g.ScaleTransform($scale/128,$scale/128)
 $brush=[Drawing.SolidBrush]::new($accent)
 $g.FillEllipse($brush,-48,-48,96,96)
 $pen=[Drawing.Pen]::new($ink,5.5)
 $pen.StartCap='Round';$pen.EndCap='Round'
 $heights=@(4,13,29,11,20,8,3)
 for($i=0;$i -lt 7;$i++){
   $x=($i-3)*11
   $h=$heights[$i]
   $g.DrawLine($pen,$x,-$h,$x,$h)
 }
 $im.Save($file,[Drawing.Imaging.ImageFormat]::Png)
 $pen.Dispose();$brush.Dispose();$g.Dispose();$im.Dispose()
}
Write-BrandIcon 1024 1024 "$assets\AppIcon.appiconset\AppIcon-512@2x.png" $false
Write-BrandIcon 180 180 "$(Split-Path -Parent $PSScriptRoot)\public\icon.png" $false
foreach($s in Get-ChildItem "$assets\Splash.imageset\*.png"){Write-BrandIcon 2732 405 $s.FullName $true}
