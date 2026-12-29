param([string]$KeyPath="$PSScriptRoot\build\drive-test.p12")
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$env:Path="$env:JAVA_HOME\bin;$env:Path"
$tools="$env:ANDROID_HOME\build-tools\36.0.0"
$android="$env:ANDROID_HOME\platforms\android-36\android.jar"
function Confirm-Step { if($LASTEXITCODE -ne 0){throw "Build step failed ($LASTEXITCODE)"} }
$dir="build\run-$([Guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Force "$dir\classes","$dir\gen","$dir\dex" | Out-Null
& "$tools\aapt2.exe" compile --dir res -o "$dir\res.zip"
Confirm-Step
& "$tools\aapt2.exe" link -I $android --manifest AndroidManifest.xml --java "$dir\gen" -o "$dir\base.apk" "$dir\res.zip"
Confirm-Step
$files=(Get-ChildItem src,"$dir\gen" -Filter *.java -Recurse).FullName
& javac '-J-Duser.language=en' -encoding UTF-8 -source 8 -target 8 -bootclasspath "$tools\core-lambda-stubs.jar;$android" -d "$dir\classes" $files
Confirm-Step
& jar cf "$dir\app.jar" -C "$dir\classes" .
Confirm-Step
& "$tools\d8.bat" --release --min-api 26 --lib $android --output "$dir\dex" "$dir\app.jar"
Confirm-Step
& jar uf "$dir\base.apk" -C "$dir\dex" classes.dex
Confirm-Step
& "$tools\zipalign.exe" -f 4 "$dir\base.apk" "$dir\aligned.apk"
Confirm-Step
if(!(Test-Path -LiteralPath $KeyPath)){
    & keytool -genkeypair -keystore $KeyPath -storetype PKCS12 -alias drive -storepass android -keypass android -keyalg RSA -keysize 3072 -validity 7300 -dname 'CN=Resonance Drive Local Test'
    Confirm-Step
}
$apk="build\Resonance-Drive-0.1.1.apk"
& "$tools\apksigner.bat" sign --ks $KeyPath --ks-pass pass:android --ks-key-alias drive --v4-signing-enabled false --out $apk "$dir\aligned.apk"
Confirm-Step
& "$tools\apksigner.bat" verify --verbose $apk
Confirm-Step
& "$tools\zipalign.exe" -c 4 $apk
Confirm-Step
& "$tools\aapt.exe" dump badging $apk | Select-Object -First 14
