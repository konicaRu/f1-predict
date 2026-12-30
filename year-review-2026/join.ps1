param($n,$slug,$turn,$live,$a,$b,$c,$title,$len)
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$v='year-review-2026/data/video'; $o="year-review-2026/out/$slug.mp4"
$f="[0:v]trim=${a}:${b},setpts=(PTS-STARTPTS)/1.35,fps=24[t];[0:v]trim=start=${b},setpts=(PTS-STARTPTS)/3,fps=24[e];[1:v]trim=${c}:5.1,setpts=PTS-STARTPTS,fps=24[l];[t][e][l]concat=n=3:v=1:a=0[v];[0:a]atrim=${a}:${b},asetpts=PTS-STARTPTS,atempo=1.35[ta];[0:a]atrim=${b}:5.16,asetpts=PTS-STARTPTS,atempo=2,atempo=1.5[ea];[1:a]atrim=${c}:5.1,asetpts=PTS-STARTPTS,afade=t=in:d=0.1[la];[ta][ea][la]concat=n=3:v=0:a=1[a]"
ffmpeg -v error -y -i "$v/$n-turn-$turn.mp4" -i "$v/$n-live-$live.mp4" -filter_complex $f -map '[v]' -map '[a]' -c:v libx264 -crf 12 -c:a aac -b:a 192k "$v/$n-joined.mp4"
if($LASTEXITCODE){ exit 1 }
node year-review-2026/video.cjs $slug "$v/$n-joined.mp4" 0 1 $title $len
if($LASTEXITCODE){ exit 1 }
ffprobe -v error -show_entries stream=codec_type,width,height,duration -of csv=p=0 $o
ffmpeg -v error -y -i $o -vf "fps=5,scale=190:-1,tile=9x4" -frames:v 1 "$v/sheet-$n.png"
$t=[math]::Round(([double]$b-[double]$a)/1.35+(5.167-[double]$b)/3-0.3,2)
ffmpeg -v error -y -ss $t -i $o -vf "fps=24,crop=560:700:104:100,scale=190:-1,tile=9x2" -frames:v 1 "$v/seam-$n.png"
ffmpeg -v error -y -i "$v/seam-$n.png" -i "$v/sheet-$n.png" -filter_complex vstack "$v/check-$n.png"
ffmpeg -v error -y -ss ([double]$title+2) -i $o -frames:v 1 "$v/final-$n.png"
exit 0
