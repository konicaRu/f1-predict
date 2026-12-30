[Console]::OutputEncoding=[Text.Encoding]::UTF8
$v='year-review-2026/data/video'; $o='year-review-2026/out/l-group.mp4'
$f="[0:v]trim=1.0:3.7,setpts=PTS-STARTPTS,fps=24[a];[0:v]trim=start=3.7,setpts=(PTS-STARTPTS)/0.6,minterpolate=fps=24:mi_mode=blend[b];[a][b]concat=n=2:v=1:a=0[v];[0:a]atrim=1.0:3.7,asetpts=PTS-STARTPTS[c];[0:a]atrim=3.7:5.16,asetpts=PTS-STARTPTS,atempo=0.6[d];[c][d]concat=n=2:v=0:a=1[s]"
ffmpeg -v error -y -i "$v/group-live-42.mp4" -filter_complex $f -map '[v]' -map '[s]' -c:v libx264 -crf 12 -c:a aac -b:a 192k "$v/group-joined.mp4"
if($LASTEXITCODE){ exit 1 }
ffprobe -v error -show_entries stream=codec_type,duration -of csv=p=0 "$v/group-joined.mp4"
node year-review-2026/video.cjs l-group "$v/group-joined.mp4" 0 1 2.3 5.1
if($LASTEXITCODE){ exit 1 }
ffprobe -v error -show_entries stream=codec_type,width,height,duration -of csv=p=0 $o
ffmpeg -v error -y -i $o -vf "fps=4,scale=480:-1,tile=4x6" -frames:v 1 "$v/sheet.png"
ffmpeg -v error -y -ss 4.2 -i $o -frames:v 1 "$v/final.png"
exit 0
