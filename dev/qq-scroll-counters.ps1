# Optional Windows metrics. Collect QQ process counters only, without reading any window contents.
param([int]$OwnerId)
$parent=Get-Process -Id $OwnerId -ErrorAction Stop
$ErrorActionPreference='Stop'
$OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
try {
 $category=[System.Diagnostics.PerformanceCounterCategory]::new('GPU Engine')
 $null=$category.ReadCategory()
} catch { $category=$null }
$slots=[Environment]::ProcessorCount
$processes=@(Get-Process -Name QQ -ErrorAction Stop)
$ids=@($processes|ForEach-Object {$_.Id})
$selectPattern='^pid_(?:'+($ids -join '|')+')_.*_engtype_(3D|VideoDecode|Copy|VideoProcessing)$'
$clock=[diagnostics.stopwatch]::StartNew()
while(!$parent.HasExited -and $clock.ElapsedMilliseconds -lt 720000) {
 $start=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
 $data=$null
 if($category){try{$data=$category.ReadCategory()['Utilization Percentage']}catch{$category=$null}}
 $load=@{'3D'=0.0;'VideoDecode'=0.0;'Copy'=0.0;'VideoProcessing'=0.0}
 $ticks=0
 foreach($i in $data.Values){ if($i.InstanceName -match $selectPattern){$key=$Matches[1];$load[$key]+=$i.RawValue;$ticks=$i.Sample.TimeStamp100nSec} }
 $total=0.0;$n=0
 foreach($p in $processes){if(!$p.HasExited){$p.Refresh();$total+=$p.TotalProcessorTime.TotalMilliseconds;$n++}}
 $now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
 $line=[ordered]@{t=$now;dt=($now-$start);cpu=$total;count=$n;threads=$slots;gpuClock=$ticks;engines=$load}|ConvertTo-Json -Compress
 [Console]::WriteLine($line)
 [Console]::Out.Flush()
 Start-Sleep -Milliseconds 230
}