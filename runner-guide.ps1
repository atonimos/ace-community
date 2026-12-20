$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
[Windows.Forms.Application]::SetHighDpiMode("PerMonitorV2")|Out-Null
$font=[Drawing.Font]::new("Segoe UI",14)
$bitmap=[Drawing.Bitmap]::new(1344,880)
$g=[Drawing.Graphics]::FromImage($bitmap)
$g.TextRenderingHint="AntiAliasGridFit"
$layout=[Drawing.SizeF]::new(1280,795)
$format=[Drawing.StringFormat]::GenericDefault.Clone()
$format.FormatFlags=[Drawing.StringFormatFlags]::LineLimit
$text=Get-Content guide.txt -Raw
$n=0
while($text.Length -gt 0){
$n++
if ($n -gt 512) { throw "Guide exceeds 512 pages" }
$count=0
$lines=0
$null=$g.MeasureString($text,$font,$layout,$format,[ref]$count,[ref]$lines)
if($count -lt 1){throw 'page'}
$g.Clear([Drawing.Color]::White)
$g.FillRectangle([Drawing.Brushes]::DarkSlateGray,0,0,1344,48)
$g.DrawString("Customer guide                                            Page $n",$font,[Drawing.Brushes]::White,30,10)
$g.DrawString($text.Substring(0,$count),$font,[Drawing.Brushes]::Black,[Drawing.RectangleF]::new(30,60,1280,800),$format)
$bitmap.Save((Join-Path $PWD "guide$n.jpg"),[Drawing.Imaging.ImageFormat]::Jpeg)
$text=$text.Substring($count)
}
$g.Dispose()
$bitmap.Dispose()
$font.Dispose()
Set-Content pages.txt $n

$form=[Windows.Forms.Form]::new()
$form.Text='ACE | Customer guide'
$form.FormBorderStyle='None'
$form.ClientSize=[Drawing.Size]::new(1344,880)
$form.StartPosition='Manual'
$form.Location=[Drawing.Point]::new(260,60)
$form.BackgroundImageLayout='Stretch'
$form.BackColor=[Drawing.Color]::DarkSlateGray
$form.Show()
$form.Refresh()
[IO.File]::WriteAllText((Join-Path $PWD 'handle.txt'),[string]$form.Handle.ToInt64())
$pages=$n
$last=0
Set-Content shown.txt 0
$clock=[Diagnostics.Stopwatch]::StartNew()
try{
while($form.Visible -and $clock.Elapsed.TotalSeconds -lt 3900 -and !(Test-Path close-guide)){
[Windows.Forms.Application]::DoEvents()
if(Test-Path page.txt){
 $n=[int](Get-Content page.txt -Raw)
 if($n -in 1..$pages -and $n -ne $last){
 $old=$form.BackgroundImage
 $form.BackgroundImage=[Drawing.Image]::FromFile((Resolve-Path "./guide$n.jpg").Path)
 $form.Refresh()
 if($old){$old.Dispose()}
 $last=$n
 [IO.File]::WriteAllText((Join-Path $PWD 'shown.txt'),[string]$n)
 }
}
Start-Sleep -Milliseconds 65
}
}finally{$form.Dispose()}
