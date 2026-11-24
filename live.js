"use strict";
const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const clock = new Intl.DateTimeFormat("zh-CN", {timeZone:"Asia/Shanghai",hour12:false,hour:"2-digit",minute:"2-digit",second:"2-digit"});
const instanceFor = {demo:"s0000",host:"observer",probe:"browser"};
const hints = {demo:"模拟数据，s0000 每 15 秒更新。其他预置实例可填 s0001 至 s9999。",host:"实测数据，采集页面所在主机的 1 分钟平均负载，每 15 秒更新。",probe:"访客实际写入的数值，所有测试点共用实例 browser。"};
let current=null, previous=null, version=0;
const params=()=>new URLSearchParams({kind:$("kind").value,instance:$("instance").value,minutes:$("minutes").value});
async function api(url, options){
  const response=await fetch(url,{cache:"no-store",...options});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||"读取失败");
  return data;
}
function cells(row, values){
  for(const value of values){const td=document.createElement("td"); td.textContent=value; row.append(td);}
}
function draw(){
  const el=$("chart"), box=el.getBoundingClientRect(), dpr=window.devicePixelRatio||1;
  el.width=Math.round(box.width*dpr);el.height=Math.round(box.height*dpr);
  const c=el.getContext("2d");c.scale(dpr,dpr);
  if(!current||box.width<70)return;
  const left=46,right=box.width-12,top=10,bottom=box.height-25;
  const data=current.points.filter(p=>Number.isFinite(p[1]));
  $("empty").hidden=!!data.length;
  let lo=Infinity,hi=-Infinity;for(const p of data){lo=Math.min(lo,p[1]);hi=Math.max(hi,p[1]);}
  if(!data.length){lo=0;hi=1;}else if(hi===lo){const pad=Math.max(1,Math.abs(hi)*0.03);lo-=pad;hi+=pad;}
  c.font="11px sans-serif";c.textAlign="right";c.fillStyle="#516865";
  for(let i=0;i<=2;i++){const y=top+(bottom-top)*i/2;c.strokeStyle="#dfebe5";c.beginPath();c.moveTo(left,y);c.lineTo(right,y);c.stroke();c.fillText(number.format(hi-(hi-lo)*i/2),left-5,y+4);}
  const x=t=>left+(t-current.start)*(right-left)/(current.end-current.start);
  const y=v=>bottom-(v-lo)*(bottom-top)/(hi-lo);
  c.strokeStyle="#14715b";c.lineWidth=2;c.beginPath();
  data.forEach(([t,v],i)=>{if(i)c.lineTo(x(t),y(v));else c.moveTo(x(t),y(v));});c.stroke();
  if(data.length){const [t,v]=data[data.length-1];c.beginPath();c.fillStyle="#125f50";c.arc(x(t),y(v),3,0,2*Math.PI);c.fill();}
  c.fillStyle="#516865";c.textAlign="left";c.fillText(clock.format(current.start),left,box.height-4);c.textAlign="right";c.fillText(clock.format(current.end),right,box.height-4);
}
async function refreshQuery(){
  const sequence=++version;
  try{
    const data=await api("api/series?"+params());
    if(sequence!==version)return;
    current=data;$("count").className="";$("count").textContent=data.points.length+" 个点";
    $("raw").replaceChildren();for(const [t,v] of [...data.points].reverse()){const tr=document.createElement("tr");cells(tr,[clock.format(t)+"."+String(t%1000).padStart(3,"0"),String(v)]);$("raw").append(tr);}
    draw();
  }catch(e){if(sequence!==version)return;current=null;$("raw").replaceChildren();$("empty").hidden=true;$("count").textContent=e.message;$("count").className="error";draw();}
}
async function stats(){
  try{
    const v=await api("api/stats");
    $("series").textContent=number.format(v.series);$("acked").textContent=number.format(v.acked);
    $("disk").textContent=number.format(v.directory_bytes/1024/1024)+" MiB";
    $("rate").textContent=previous&&v.timestamp>previous.timestamp&&v.acked>=previous.acked?number.format((v.acked-previous.acked)*1000/(v.timestamp-previous.timestamp))+" 点/秒":"采样中";
    previous=v;$("status").textContent="已连接 · "+clock.format(v.timestamp)+" 北京时间";
  }catch(e){previous=null;for(const id of ["series","acked","disk","rate"])$(id).textContent="—";$("status").textContent=e.message;}
}
function selectKind(){const kind=$("kind").value;$("instance").value=instanceFor[kind];$("instance").readOnly=kind!=="demo";$("source").textContent=hints[kind];}
$("kind").addEventListener("change",()=>{selectKind();refreshQuery();});
$("minutes").addEventListener("change",refreshQuery);
$("query").addEventListener("submit",e=>{e.preventDefault();refreshQuery();});
$("probe").addEventListener("submit",async e=>{
  e.preventDefault();const button=e.currentTarget.querySelector("button");button.disabled=true;$("receipt").className="";$("receipt").textContent="正在写入并按时间戳核对…";
  try{
    const data=await api("api/sample",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({value:$("value").valueAsNumber})});
    $("receipt").textContent=clock.format(data.timestamp)+"."+String(data.timestamp%1000).padStart(3,"0")+" 北京时间 · 已写入并从引擎读回 "+data.value;
    $("kind").value="probe";selectKind();await Promise.all([refreshQuery(),stats()]);
  }catch(err){$("receipt").textContent=err.message;$("receipt").className="error";}
  finally{button.disabled=false;}
});
function benchmarkRows(id, values) {
  const body = $(id);
  for (const row of values) {
    const tr = document.createElement("tr");
    cells(tr, row);
    body.append(tr);
  }
}
async function benchmarks() {
  try {
    const data = await api("api/benchmarks");
    benchmarkRows("bench-r2", data.r2.rows.map(({concurrency, hourwing, vm}) => [
      concurrency, number.format(hourwing.rate), number.format(vm.rate),
      hourwing.running_disk.toFixed(4), vm.running_disk.toFixed(4),
      hourwing.restarted_disk.toFixed(4), vm.restarted_disk.toFixed(4),
    ]));
    benchmarkRows("bench", data.rows.map(({concurrency, cdb, vm}) => [
      concurrency, number.format(Math.round(cdb.rate)), number.format(Math.round(vm.rate)),
      cdb.disk.toFixed(4), vm.disk.toFixed(4),
    ]));
    $("memory").textContent = "早期版本单独运行 30 分钟的稳态内存，每条活跃序列约占时羽 " +
      data.rss.cdb.toFixed(1) + " 字节，VictoriaMetrics " + data.rss.vm.toFixed(1) + " 字节。";
  } catch (error) {
    $("bench-error").hidden = false;
  }
}
$("prometheus-link").hidden = !window.location.pathname.startsWith("/bench/");
selectKind();benchmarks();
async function poll(){await Promise.all([stats(),refreshQuery()]);setTimeout(poll,10000);}
poll();new ResizeObserver(draw).observe($("chart").parentNode);
