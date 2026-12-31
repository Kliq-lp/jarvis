// JARVIS — interface holográfica controlada pelas mãos (MediaPipe HandLandmarker)
// Visual original inspirado em laboratório futurista; sem imagem/marca de filme.
// Leve pro celular: câmera 640x480, detecção ~15/s em frame de 256px, canvas DPR 1.
const $ = id => document.getElementById(id);
const video = $('camera'), tela = $('tela'), ctx = tela.getContext('2d');
const statusEl = $('status'), inicio = $('inicio'), erroEl = $('erro'), passosEl = $('passos');
const controlesEl = $('controles'), btnCamera = $('btn-camera'), btnTrocar = $('btn-trocar'), btnRetry = $('btn-retry');
const params = new URLSearchParams(location.search);
const demo = params.has('demo');
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const lerp = (a,b,t)=>a+(b-a)*t;
window.__eventos = [];

// ---------- estado dos hologramas (coordenadas normalizadas 0..1) ----------
let escalaGlobal = 1;                 // duas mãos afastando amplia
let foco = 0;                         // painel em destaque (varrer troca)
const PAINEIS_BASE = [
  { id:'brasil', titulo:'🇧🇷 BRASIL AO VIVO',   x:.03,  y:.115, w:.275, h:.30 },
  { id:'clima',  titulo:'☀ CAMPINAS · CLIMA',  x:.03,  y:.445, w:.275, h:.25 },
  { id:'relogio',titulo:'CLOCK',               x:.03,  y:.725, w:.275, h:.17 },
  { id:'trump',  titulo:'🍊 ALERTA LARANJA',   x:.695, y:.115, w:.275, h:.30, laranja:true },
  { id:'status', titulo:'SYSTEM STATUS',       x:.695, y:.445, w:.275, h:.25 },
  { id:'rede',   titulo:'NETWORK // UPLINK',   x:.695, y:.725, w:.275, h:.17 },
];
let paineis = [];
function resetPaineis(){
  paineis = PAINEIS_BASE.map(p=>({...p}));
  if (innerWidth < innerHeight){          // celular em pé: painéis mais largos, sem cortar texto
    const retrato = { brasil:[.025,.105,.465,.225], trump:[.51,.105,.465,.225],
                      clima:[.025,.35,.465,.20], status:[.51,.35,.465,.20],
                      relogio:[.025,.57,.465,.155], rede:[.51,.57,.465,.155] };
    for (const p of paineis){ const r = retrato[p.id]; if (r) [p.x,p.y,p.w,p.h] = r; }
  }
  escalaGlobal = 1; foco = 0;
}
resetPaineis();
const cubo = { x:.5, y:.42, r:.085, solto:false, vx:0, vy:0, giro:0 };
let maosAtuais = [];                  // [{lm, centro, pinch, pinchPonto, aberta, tamanho}]
let arrastando = null;                // {tipo:'painel'|'cubo', ref, dx, dy}
let pinchAnterior = [false,false];
let pinchFecharInicio = 0;
let distDuasMaos = null;
let historicoPalma = [];              // pra detectar varrer
let ultimoVarre = 0;
const logs = ['> boot sequence .......... OK','> hand tracking .......... ONLINE','> hologram projector ..... 98%','> uplink ................. ESTÁVEL','> todos os sistemas nominais'];

// ---------- dados reais do Brasil (APIs públicas, sem chave) ----------
const dados = { dolar:null, euro:null, selic:null, ipca:null, populacao:null,
  clima:null, atualizadoEm:null, fontesOk:[], fontesFalha:[] };
const fmtBRL = v => v==null ? '—' : 'R$ ' + Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const fmtPct = v => v==null ? '' : (Number(v)>=0?'+':'') + Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}) + '% hoje';
async function buscarJSON(url){
  const ctl = new AbortController(); const timer = setTimeout(()=>ctl.abort(), 7000);
  try{ const r = await fetch(url, { signal:ctl.signal }); if (!r.ok) throw new Error('HTTP '+r.status); return await r.json(); }
  finally{ clearTimeout(timer); }
}
const CLIMA_TXT = {0:'céu limpo ☀',1:'quase limpo 🌤',2:'parcialmente nublado ⛅',3:'nublado ☁',45:'neblina 🌫',48:'neblina 🌫',
  51:'garoa 🌦',53:'garoa 🌦',55:'garoa forte 🌦',61:'chuva leve 🌧',63:'chuva 🌧',65:'chuva forte 🌧',
  80:'pancadas de chuva 🌦',81:'pancadas de chuva 🌦',82:'temporal 🌩',95:'trovoada ⛈',96:'trovoada ⛈',99:'trovoada ⛈'};
async function atualizarDados(){
  dados.fontesOk = []; dados.fontesFalha = [];
  const tarefas = [
    ['AwesomeAPI', async ()=>{ const j = await buscarJSON('https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL');
      dados.dolar = { valor:+j.USDBRL.bid, variacao:+j.USDBRL.pctChange, quando:j.USDBRL.create_date };
      dados.euro  = { valor:+j.EURBRL.bid, variacao:+j.EURBRL.pctChange, quando:j.EURBRL.create_date }; }],
    ['Open-Meteo', async ()=>{ const j = await buscarJSON('https://api.open-meteo.com/v1/forecast?latitude=-22.9056&longitude=-47.0608&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=America%2FSao_Paulo');
      dados.clima = { temp:j.current.temperature_2m, umidade:j.current.relative_humidity_2m,
        vento:j.current.wind_speed_10m, texto:CLIMA_TXT[j.current.weather_code] || 'tempo variável',
        max:j.daily?.temperature_2m_max?.[0], min:j.daily?.temperature_2m_min?.[0] }; }],
    ['Banco Central', async ()=>{ const [s,i] = await Promise.all([
        buscarJSON('https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json'),
        buscarJSON('https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados/ultimos/1?formato=json') ]);
      dados.selic = { valor:+s[0].valor, quando:s[0].data };
      dados.ipca  = { valor:+i[0].valor, quando:i[0].data }; }],
    ['IBGE', async ()=>{ const j = await buscarJSON('https://servicodados.ibge.gov.br/api/v1/projecoes/populacao');
      dados.populacao = j.populacao; }],
  ];
  await Promise.allSettled(tarefas.map(async ([nome,fn])=>{
    try{ await fn(); dados.fontesOk.push(nome); }catch(e){ dados.fontesFalha.push(nome); } }));
  dados.atualizadoEm = new Date();
  window.__eventos.push('dados:' + (dados.fontesOk.join(',') || 'nenhuma fonte'));
  if (expandidoId) preencherExpandido(expandidoId);   // atualiza o painel aberto
}
atualizarDados();
setInterval(atualizarDados, 5*60*1000);               // refresca a cada 5 min

// ---------- painel satírico: ALERTA LARANJA 🍊 (zoeira, sem ameaça) ----------
const PIADAS_TRUMP = [
  'Nível de bronzeamento artificial: CRÍTICO 🍊',
  'Tarifa nova detectada… até no cafezinho? ☕',
  'Muro de ideias segue sem financiamento 🧱',
  'Cabelo em modo voo autônomo 💨',
  'Sensor de fake news apitou de novo 📢',
  'Ego maior que o orçamento da NASA 🚀',
  'Tweet furioso previsto para as 3h da manhã 🐦',
  'Prometeu, prometeu… e o relatório cadê? 📄',
  'Diplomacia nível: gritar no microfone 🎤',
  'O laranja oficial foi atualizado pra versão 2.0 🍊',
];

// ---------- expandir / fechar painel ----------
let expandidoId = null;
const expandidoEl = $('expandido');
function linhaDado(rotulo, valor, extra, negativo){
  return `<div class="linha-dado"><span>${rotulo}</span><strong>${valor}${extra?`<small class="${negativo?'neg':''}">${extra}</small>`:''}</strong></div>`;
}
function conteudoExpandido(id){
  const hora = dados.atualizadoEm ? dados.atualizadoEm.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}) : '—';
  const semDados = '<p class="texto">Sem conexão com as fontes agora, senhor. Os hologramas seguem online e eu tento de novo em alguns minutos. 📡</p>';
  if (id==='brasil'){
    if (!dados.dolar && !dados.selic) return { html:semDados, fonte:'Fontes: AwesomeAPI · Banco Central · IBGE' };
    return { html:
      linhaDado('💵 Dólar comercial', fmtBRL(dados.dolar?.valor), fmtPct(dados.dolar?.variacao), dados.dolar?.variacao<0) +
      linhaDado('💶 Euro comercial', fmtBRL(dados.euro?.valor), fmtPct(dados.euro?.variacao), dados.euro?.variacao<0) +
      linhaDado('🏦 Selic (meta)', dados.selic ? dados.selic.valor.toLocaleString('pt-BR')+'% a.a.' : '—', dados.selic ? 'desde '+dados.selic.quando : '') +
      linhaDado('📈 IPCA (mês)', dados.ipca ? dados.ipca.valor.toLocaleString('pt-BR')+'%' : '—', dados.ipca ? 'referência '+dados.ipca.quando : '') +
      linhaDado('👥 População do Brasil', dados.populacao ? Number(dados.populacao).toLocaleString('pt-BR') : '—', 'projeção IBGE'),
      fonte:`Fontes ao vivo: AwesomeAPI · Banco Central (SGS) · IBGE — atualizado às ${hora}` };
  }
  if (id==='clima'){
    if (!dados.clima) return { html:semDados, fonte:'Fonte: Open-Meteo' };
    const c = dados.clima;
    return { html:
      linhaDado('🌡 Temperatura agora', Math.round(c.temp)+'°C', c.texto) +
      linhaDado('🔺 Máxima de hoje', c.max!=null ? Math.round(c.max)+'°C' : '—') +
      linhaDado('🔻 Mínima de hoje', c.min!=null ? Math.round(c.min)+'°C' : '—') +
      linhaDado('💧 Umidade do ar', Math.round(c.umidade)+'%') +
      linhaDado('💨 Vento', Math.round(c.vento)+' km/h'),
      fonte:`Fonte ao vivo: Open-Meteo (Campinas/SP) — atualizado às ${hora}` };
  }
  if (id==='trump'){
    const piadas = [...PIADAS_TRUMP].sort(()=>Math.random()-.5).slice(0,4);
    return { html:'<p class="texto">🍊 <strong>Relatório de sátira do laboratório</strong> — monitoramento bem-humorado do presidente dos EUA:</p>' +
      piadas.map(p=>`<div class="linha-dado"><span>${p}</span><strong>⚠</strong></div>`).join('') +
      '<p class="texto">Conclusão do JARVIS: o Brasil segue de boa, com cafezinho, futebol e dólar sendo vigiado no painel ao lado. 🇧🇷</p>',
      fonte:'Fonte: departamento de zoeira do laboratório (sátira, sem dados oficiais)' };
  }
  if (id==='relogio'){
    const d = new Date();
    return { html:
      linhaDado('🕐 Hora agora', d.toLocaleTimeString('pt-BR')) +
      linhaDado('📅 Data', d.toLocaleDateString('pt-BR',{day:'2-digit',month:'long',year:'numeric'})) +
      linhaDado('🗓 Dia da semana', d.toLocaleDateString('pt-BR',{weekday:'long'})),
      fonte:'Relógio do seu aparelho (America/Sao_Paulo)' };
  }
  if (id==='status') return { html:'<p class="texto">Todos os sistemas do laboratório nominais, senhor: hand tracking online, projetor holográfico em 98%, uplink estável e cubo de energia sob controle da sua palma. ✋</p>' +
    linhaDado('🤖 IA das mãos','ONLINE') + linhaDado('🔋 Energia do cubo','98%') + linhaDado('📡 Uplink','ESTÁVEL'),
    fonte:'Telemetria interna do laboratório (simulada)' };
  return { html:'<p class="texto">Rede do laboratório operando: nós holográficos sincronizados e tráfego fluindo sem congestionamento. Os dados reais do Brasil chegam pelas APIs públicas dos painéis vizinhos. 🌐</p>' +
    linhaDado('🌐 Nós ativos','14') + linhaDado('📶 Latência','baixa') +
    linhaDado('🇧🇷 Fontes BR online', dados.fontesOk.length ? dados.fontesOk.join(' · ') : 'conectando…'),
    fonte:`Atualizado às ${hora}` };
}
function preencherExpandido(id){
  const painel = paineis.find(p=>p.id===id) || PAINEIS_BASE.find(p=>p.id===id);
  const { html, fonte } = conteudoExpandido(id);
  $('expandido-titulo').textContent = painel ? painel.titulo : id;
  $('expandido-conteudo').innerHTML = html;
  $('expandido-fonte').textContent = fonte;
  document.querySelector('.expandido-caixa').classList.toggle('laranja', id==='trump');
}
function expandirPainel(id){
  expandidoId = id; preencherExpandido(id);
  expandidoEl.hidden = false;
  window.__eventos.push('expandiu:'+id);
  statusEl.textContent = '👆 painel expandido — clique ou pinch rápido pra fechar';
}
function fecharExpandido(){
  if (!expandidoId) return;
  window.__eventos.push('fechou:'+expandidoId);
  expandidoId = null; expandidoEl.hidden = true;
  statusEl.textContent = '◉ hologramas online — mostre a palma da mão';
}
expandidoEl.addEventListener('click', fecharExpandido);
$('btn-fechar-expandido').addEventListener('click', e=>{ e.stopPropagation(); fecharExpandido(); });
addEventListener('keydown', e=>{ if (e.key==='Escape') fecharExpandido(); });
window.__jarvis = { expandir:expandirPainel, fechar:fecharExpandido, dados };

function ajustarCanvas(){ tela.width = innerWidth; tela.height = innerHeight; } // DPR 1: leve
addEventListener('resize', ajustarCanvas); ajustarCanvas();
const px = p => ({ x:(espelhado ? 1-p.x : p.x)*tela.width, y:p.y*tela.height });

// ---------- geometria da mão ----------
const dist = (a,b)=>Math.hypot(a.x-b.x, a.y-b.y);
let espelhado = true;
function analisarMao(lm){
  const tamanho = Math.max(.01, dist(lm[0], lm[9]));
  const esticado = (ponta,meio)=>dist(lm[ponta],lm[0]) > dist(lm[meio],lm[0])*1.14;
  const aberta = esticado(8,6)&&esticado(12,10)&&esticado(16,14)&&esticado(20,18);
  const centro = { x:(lm[0].x+lm[5].x+lm[9].x+lm[13].x+lm[17].x)/5, y:(lm[0].y+lm[5].y+lm[9].y+lm[13].y+lm[17].y)/5 };
  const pinchDist = dist(lm[4], lm[8]) / tamanho;
  return { lm, tamanho, aberta, centro,
    pinch: pinchDist < .5,
    pinchPonto: { x:(lm[4].x+lm[8].x)/2, y:(lm[4].y+lm[8].y)/2 },
    palma: { x:centro.x, y:centro.y - tamanho*.9 } };   // cubo flutua acima da palma
}
const telaXY = p => ({ x: espelhado ? 1-p.x : p.x, y:p.y });  // normalizado já espelhado

// ---------- gestos ----------
function processarGestos(maos, agora){
  maosAtuais = maos;
  // duas mãos: afastar/aproximar amplia/diminui
  if (maos.length >= 2){
    const d = dist(maos[0].centro, maos[1].centro);
    if (distDuasMaos && d > .05){
      const nova = clamp(escalaGlobal * (d/distDuasMaos), .55, 2.1);
      if (Math.abs(nova-escalaGlobal) > .004) window.__eventos.push('zoom:'+nova.toFixed(2));
      escalaGlobal = nova;
    }
    distDuasMaos = d;
  } else distDuasMaos = null;

  const mao = maos[0];
  if (!mao){ arrastando = null; pinchAnterior = [false,false]; historicoPalma = []; return; }
  const ponto = telaXY(mao.pinchPonto);

  // painel expandido: pinch rápido em qualquer lugar fecha
  if (expandidoId){
    if (mao.pinch && !pinchAnterior[0]) pinchFecharInicio = agora;
    if (!mao.pinch && pinchAnterior[0] && pinchFecharInicio && agora-pinchFecharInicio < 600){ fecharExpandido(); pinchFecharInicio = 0; }
    pinchAnterior[0] = mao.pinch;
    return;
  }

  // pinch: pegar / arrastar / soltar (rápido e parado = expandir o painel)
  if (mao.pinch && !pinchAnterior[0] && !arrastando){
    const dc = Math.hypot(ponto.x-cubo.x, ponto.y-cubo.y);
    if (dc < cubo.r*escalaGlobal*1.7){ arrastando = { tipo:'cubo', dx:cubo.x-ponto.x, dy:cubo.y-ponto.y }; cubo.solto = true; }
    else {
      for (let i=paineis.length-1;i>=0;i--){ const p=paineis[i];
        const w=p.w*escalaGlobal, h=p.h*escalaGlobal;
        if (ponto.x>p.x && ponto.x<p.x+w && ponto.y>p.y && ponto.y<p.y+h){
          arrastando = { tipo:'painel', ref:p, dx:p.x-ponto.x, dy:p.y-ponto.y }; foco = i; break; } }
    }
    if (arrastando){ arrastando.inicio = agora; arrastando.x0 = ponto.x; arrastando.y0 = ponto.y; arrastando.moveu = 0;
      window.__eventos.push('pegou:'+arrastando.tipo); statusEl.textContent = '🤏 segurando '+(arrastando.tipo==='cubo'?'o cubo':'o painel')+' — arraste, ou solte rápido pra expandir'; }
  }
  if (mao.pinch && arrastando){
    arrastando.moveu = Math.max(arrastando.moveu||0, Math.hypot(ponto.x-arrastando.x0, ponto.y-arrastando.y0));
    if (arrastando.tipo==='cubo'){ cubo.x = clamp(ponto.x+arrastando.dx,.05,.95); cubo.y = clamp(ponto.y+arrastando.dy,.08,.92); }
    else { arrastando.ref.x = clamp(ponto.x+arrastando.dx,-.1,.92); arrastando.ref.y = clamp(ponto.y+arrastando.dy,.04,.9); }
  }
  if (!mao.pinch && arrastando){
    const foiToque = arrastando.tipo==='painel' && agora-(arrastando.inicio||0) < 450 && (arrastando.moveu||0) < .035;
    window.__eventos.push('soltou:'+arrastando.tipo);
    const ref = arrastando.ref; arrastando = null;
    if (foiToque) expandirPainel(ref.id);
  }
  pinchAnterior[0] = mao.pinch;

  // cubo sobre a palma aberta (se não foi largado longe)
  if (!arrastando && mao.aberta){
    const alvo = telaXY(mao.palma);
    if (!cubo.solto || Math.hypot(alvo.x-cubo.x, alvo.y-cubo.y) < .3){
      cubo.x = lerp(cubo.x, alvo.x, .22); cubo.y = lerp(cubo.y, alvo.y, .22); cubo.solto = false;
    }
  }

  // varrer: palma aberta rápida na horizontal troca o painel em destaque
  const c = telaXY(mao.centro);
  historicoPalma.push({ t:agora, x:c.x, aberta:mao.aberta && !mao.pinch });
  historicoPalma = historicoPalma.filter(p=>agora-p.t<420);
  if (mao.aberta && !mao.pinch && agora-ultimoVarre > 900 && historicoPalma.length > 3){
    const velho = historicoPalma[0], dx = c.x - velho.x;
    if (Math.abs(dx) > .34 && historicoPalma.every(p=>p.aberta)){
      foco = (foco + (dx>0?1:paineis.length-1)) % paineis.length;
      ultimoVarre = agora; historicoPalma = [];
      window.__eventos.push('varreu:'+paineis[foco].id);
      statusEl.textContent = '👋 painel em destaque: '+paineis[foco].titulo;
    }
  }
}

// ---------- desenho holográfico ----------
const CONEXOES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
function painelMoldura(x,y,w,h,destaque,titulo,laranja){
  ctx.save();
  ctx.fillStyle = laranja ? 'rgba(120,55,5,.36)' : (destaque ? 'rgba(10,90,150,.34)' : 'rgba(6,55,100,.30)');
  ctx.strokeStyle = laranja ? 'rgba(255,170,80,.9)' : (destaque ? 'rgba(140,240,255,.95)' : 'rgba(56,225,255,.65)');
  ctx.lineWidth = destaque ? 2 : 1.2;
  ctx.beginPath(); ctx.rect(x,y,w,h); ctx.fill(); ctx.stroke();
  const c = Math.min(16, w*.12);                       // cantos tecnológicos
  ctx.strokeStyle = 'rgba(190,250,255,.95)'; ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [cx,cy,sx,sy] of [[x,y,1,1],[x+w,y,-1,1],[x,y+h,1,-1],[x+w,y+h,-1,-1]]){
    ctx.moveTo(cx+sx*c,cy); ctx.lineTo(cx,cy); ctx.lineTo(cx,cy+sy*c); }
  ctx.stroke();
  ctx.fillStyle = laranja ? 'rgba(255,140,40,.22)' : 'rgba(56,225,255,.16)'; ctx.fillRect(x,y,w,22);
  ctx.fillStyle = laranja ? '#ffd9ae' : '#bffcff'; ctx.font = '700 11px "Segoe UI",sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(titulo, x+9, y+15);
  ctx.fillStyle = 'rgba(123,241,168,.9)'; ctx.beginPath(); ctx.arc(x+w-13,y+11,3.4,0,7); ctx.fill();
  ctx.restore();
}
function barras(x,y,w,t){
  const itens = [['POWER',.86+.1*Math.sin(t*.9)],['CPU',.45+.3*Math.sin(t*1.7+2)],['MEM',.62+.15*Math.sin(t*.6+4)],['TEMP',.38+.12*Math.sin(t*1.1+1)]];
  ctx.font = '600 10px monospace'; ctx.textAlign = 'left';
  itens.forEach(([nome,v],i)=>{
    const yy = y + i*26;
    ctx.fillStyle = '#8fd8f2'; ctx.fillText(nome, x, yy+4);
    ctx.strokeStyle = 'rgba(56,225,255,.5)'; ctx.strokeRect(x+44, yy-6, w-88, 10);
    ctx.fillStyle = v>.8 ? 'rgba(255,190,80,.9)' : 'rgba(56,225,255,.85)';
    ctx.fillRect(x+45, yy-5, (w-90)*clamp(v,0,1), 8);
    ctx.fillStyle = '#d8f6ff'; ctx.fillText(Math.round(v*100)+'%', x+w-38, yy+4);
  });
}
function rede(x,y,w,h,t){
  const nos = [];
  for (let i=0;i<14;i++) nos.push({ x:x+((i*37)%100)/100*w, y:y+((i*53)%100)/100*h });
  ctx.strokeStyle = 'rgba(56,225,255,.35)'; ctx.lineWidth = 1; ctx.beginPath();
  nos.forEach((n,i)=>{ const m = nos[(i+3)%nos.length]; ctx.moveTo(n.x,n.y); ctx.lineTo(m.x,m.y); });
  ctx.stroke();
  nos.forEach((n,i)=>{ const r = 2.4+1.6*Math.sin(t*2.4+i);
    ctx.fillStyle = i%4 ? '#38e1ff' : '#ffd166'; ctx.beginPath(); ctx.arc(n.x,n.y,Math.max(1.2,r),0,7); ctx.fill(); });
  ctx.strokeStyle = 'rgba(56,225,255,.75)'; ctx.beginPath();   // gráfico de tráfego
  for (let i=0;i<=40;i++){ const gx=x+i/40*w, gy=y+h-6-(Math.sin(i*.55+t*2.2)*.5+.5)*(h*.32);
    i?ctx.lineTo(gx,gy):ctx.moveTo(gx,gy); }
  ctx.stroke();
}
function relogio(x,y,w,h){
  const d = new Date(), hh = String(d.getHours()).padStart(2,'0'), mm = String(d.getMinutes()).padStart(2,'0'), ss = String(d.getSeconds()).padStart(2,'0');
  ctx.fillStyle = '#eafcff'; ctx.textAlign = 'center';
  ctx.font = `800 ${Math.round(Math.min(w*.24,h*.42))}px "Segoe UI",sans-serif`;
  ctx.fillText(`${hh}:${mm}`, x+w/2, y+h*.58);
  ctx.font = '600 11px monospace'; ctx.fillStyle = '#8fd8f2';
  ctx.fillText(`${ss}s · ${d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})}`, x+w/2, y+h*.82);
  ctx.textAlign = 'left';
}
function logPainel(x,y,w,h,t){
  ctx.font = '11px monospace'; ctx.textAlign = 'left';
  logs.forEach((linha,i)=>{ ctx.fillStyle = i===logs.length-1 ? '#bffcff' : 'rgba(140,215,245,.75)';
    ctx.fillText(linha.slice(0, Math.floor(w/6.6)), x, y+14+i*Math.min(20,(h-16)/5)); });
  if (Math.floor(t*2)%2) { ctx.fillStyle='#38e1ff'; ctx.fillRect(x+4, y+h-12, 8, 11); }
}
function espectro(x,y,w,h,t){
  const n = 28, bw = w/n;
  for (let i=0;i<n;i++){ const v = .25+.75*Math.abs(Math.sin(t*3.1+i*.7)*Math.sin(t*1.3+i*.23));
    ctx.fillStyle = `rgba(56,225,255,${.35+v*.6})`;
    ctx.fillRect(x+i*bw+1, y+h-v*h, bw-2, v*h); }
}
function linhasPainel(x,y,w,h,linhas,corValor){
  // linhas: [[rótulo, valor], ...] — valor grande à direita
  const passo = Math.min(34, h/Math.max(1,linhas.length));
  linhas.forEach(([rotulo,valor],i)=>{
    const yy = y + passo*(i+.72);
    ctx.font = '600 10.5px "Segoe UI",sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#8fd8f2';
    ctx.fillText(rotulo, x, yy);
    ctx.font = `800 ${Math.round(clamp(w*.085,13,19))}px "Segoe UI",sans-serif`; ctx.textAlign = 'right';
    ctx.fillStyle = corValor || '#eafcff'; ctx.fillText(valor, x+w, yy);
  });
  ctx.textAlign = 'left';
}
function painelBrasil(x,y,w,h){
  if (!dados.dolar && !dados.selic){ linhasPainel(x,y,w,h,[['buscando dados','…'],['AwesomeAPI · BCB','📡']]); return; }
  linhasPainel(x,y,w,h,[
    ['💵 Dólar', fmtBRL(dados.dolar?.valor)],
    ['💶 Euro', fmtBRL(dados.euro?.valor)],
    ['🏦 Selic', dados.selic ? dados.selic.valor.toLocaleString('pt-BR')+'%' : '—'],
    ['📈 IPCA mês', dados.ipca ? dados.ipca.valor.toLocaleString('pt-BR')+'%' : '—'],
  ]);
}
function painelClima(x,y,w,h){
  if (!dados.clima){ linhasPainel(x,y,w,h,[['buscando clima','…'],['Open-Meteo','📡']]); return; }
  const c = dados.clima;
  linhasPainel(x,y,w,h,[
    ['🌡 Agora', Math.round(c.temp)+'°C'],
    ['⛅ Céu', (c.texto.match(/\p{Extended_Pictographic}/u)||['—'])[0]],
    ['💧 Umidade', Math.round(c.umidade)+'%'],
  ]);
}
function painelTrump(x,y,w,h,t){
  const piada = PIADAS_TRUMP[Math.floor(t/4) % PIADAS_TRUMP.length];
  ctx.font = `${Math.round(clamp(w*.17,26,42))}px serif`; ctx.textAlign = 'center';
  ctx.fillText('🍊', x+w/2, y+Math.min(52,h*.42));
  ctx.font = '700 12px "Segoe UI",sans-serif'; ctx.fillStyle = '#ffd9ae';
  const palavras = piada.split(' '); let linha = '', ly = y+Math.min(52,h*.42)+24;
  for (const palavra of palavras){
    if (ctx.measureText(linha+' '+palavra).width > w-8 && linha){ ctx.fillText(linha, x+w/2, ly); ly += 17; linha = palavra; }
    else linha = linha ? linha+' '+palavra : palavra;
  }
  if (linha && ly < y+h) ctx.fillText(linha, x+w/2, ly);
  ctx.textAlign = 'left';
}
function desenharCubo(cx,cy,r,t){
  cubo.giro += .016;
  const a = cubo.giro, b = .55 + .25*Math.sin(t*.7);
  const verts = [];
  for (const sx of [-1,1]) for (const sy of [-1,1]) for (const sz of [-1,1]){
    let X=sx, Y=sy, Z=sz;
    [X,Z] = [X*Math.cos(a)-Z*Math.sin(a), X*Math.sin(a)+Z*Math.cos(a)];
    [Y,Z] = [Y*Math.cos(b)-Z*Math.sin(b), Y*Math.sin(b)+Z*Math.cos(b)];
    const esc = 2.6/(2.6+Z*.55);
    verts.push({ x:cx+X*r*esc, y:cy+Y*r*esc, z:Z });
  }
  const arestas = [[0,1],[0,2],[0,4],[1,3],[1,5],[2,3],[2,6],[3,7],[4,5],[4,6],[5,7],[6,7]];
  // halo + núcleo de energia
  const halo = ctx.createRadialGradient(cx,cy,0,cx,cy,r*2.1);
  halo.addColorStop(0,'rgba(190,250,255,.5)'); halo.addColorStop(.35,'rgba(56,225,255,.18)'); halo.addColorStop(1,'rgba(56,225,255,0)');
  ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx,cy,r*2.1,0,7); ctx.fill();
  ctx.strokeStyle = 'rgba(56,225,255,.5)'; ctx.lineWidth = 1;   // anéis orbitais
  for (const [rx,ry,rot] of [[1.55,.42,a*.7],[1.35,.6,-a*.5]]){
    ctx.save(); ctx.translate(cx,cy); ctx.rotate(rot);
    ctx.beginPath(); ctx.ellipse(0,0,r*rx,r*ry,0,0,7); ctx.stroke(); ctx.restore(); }
  ctx.lineCap = 'round';
  for (const [i,j] of arestas){
    ctx.strokeStyle = `rgba(170,245,255,${.55+.4*((verts[i].z+1)/2)})`;
    ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(verts[i].x,verts[i].y); ctx.lineTo(verts[j].x,verts[j].y); ctx.stroke(); }
  for (const v of verts){ ctx.fillStyle = '#eaffff'; ctx.beginPath(); ctx.arc(v.x,v.y,2.6,0,7); ctx.fill(); }
  const nuc = ctx.createRadialGradient(cx,cy,0,cx,cy,r*.5);
  nuc.addColorStop(0,'#ffffff'); nuc.addColorStop(.5,'rgba(140,240,255,.85)'); nuc.addColorStop(1,'rgba(56,225,255,0)');
  ctx.fillStyle = nuc; ctx.beginPath(); ctx.arc(cx,cy,r*.5*(1+.12*Math.sin(t*4)),0,7); ctx.fill();
}
function desenharMaos(maos){
  for (const m of maos){
    ctx.strokeStyle = m.pinch ? '#ffd166' : 'rgba(120,235,255,.85)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [a,b] of CONEXOES){ const A=px(m.lm[a]), B=px(m.lm[b]); ctx.moveTo(A.x,A.y); ctx.lineTo(B.x,B.y); }
    ctx.stroke();
    ctx.fillStyle = m.pinch ? '#ffd166' : '#bffcff';
    for (const p of m.lm){ const P=px(p); ctx.beginPath(); ctx.arc(P.x,P.y,3,0,7); ctx.fill(); }
    if (m.pinch){ const P=px(m.pinchPonto);
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(P.x,P.y,16,0,7); ctx.stroke(); }
  }
}
let demoFundo = false;
function desenhar(agora){
  const t = agora/1000, W = tela.width, H = tela.height;
  ctx.clearRect(0,0,W,H);
  if (demoFundo){
    const g = ctx.createRadialGradient(W/2,H*.42,40,W/2,H*.42,Math.max(W,H)*.75);
    g.addColorStop(0,'#0d3358'); g.addColorStop(.6,'#061a30'); g.addColorStop(1,'#020a14');
    ctx.fillStyle = g; ctx.fillRect(0,0,W,H);
    ctx.strokeStyle = 'rgba(56,225,255,.10)'; ctx.lineWidth = 1;    // grade do laboratório
    ctx.beginPath();
    for (let x=0;x<W;x+=44){ ctx.moveTo(x,0); ctx.lineTo(x,H); }
    for (let y=0;y<H;y+=44){ ctx.moveTo(0,y); ctx.lineTo(W,y); }
    ctx.stroke();
    ctx.font = `${Math.round(Math.min(W,H)*.52)}px serif`; ctx.textAlign = 'center';
    ctx.globalAlpha = .9; ctx.fillText('🧑', W/2, H*.86); ctx.globalAlpha = 1; ctx.textAlign = 'left';
  }
  // varredura holográfica
  const sy = ((t*46) % (H+160)) - 80;
  const grad = ctx.createLinearGradient(0,sy-40,0,sy+40);
  grad.addColorStop(0,'rgba(56,225,255,0)'); grad.addColorStop(.5,'rgba(56,225,255,.07)'); grad.addColorStop(1,'rgba(56,225,255,0)');
  ctx.fillStyle = grad; ctx.fillRect(0,sy-40,W,80);

  paineis.forEach((p,i)=>{
    const flutua = Math.sin(t*1.1 + i*1.7)*4;
    const x=p.x*W, y=p.y*H+flutua, w=p.w*W*escalaGlobal, h=p.h*H*escalaGlobal;
    painelMoldura(x,y,w,h,i===foco,p.titulo,p.laranja);
    const ix=x+12, iy=y+34, iw=w-24, ih=h-46;
    if (ih < 20 || iw < 40) return;
    if (p.id==='brasil') painelBrasil(ix,iy,iw,ih);
    else if (p.id==='clima') painelClima(ix,iy,iw,ih);
    else if (p.id==='trump') painelTrump(ix,iy,iw,ih,t);
    else if (p.id==='status') barras(ix,iy+8,iw,t);
    else if (p.id==='rede') rede(ix,iy,iw,ih,t);
    else if (p.id==='relogio') relogio(ix,iy-8,iw,ih+16);
  });
  desenharCubo(cubo.x*W, cubo.y*H + Math.sin(t*1.6)*5, cubo.r*Math.min(W,H)*escalaGlobal, t);
  desenharMaos(maosAtuais);
}
function loopDesenho(agora){ desenhar(agora); requestAnimationFrame(loopDesenho); }
requestAnimationFrame(loopDesenho);

// ---------- câmera (leve) + MediaPipe ----------
let landmarker = null, streamAtual = null, facingAtual = 'user', rodando = false, abrindoCamera = false;
function marcarPasso(nome, estado){ const li = passosEl.querySelector(`[data-passo="${nome}"]`); if (li) li.className = estado; }
function mostrarErro(titulo, e, dica){
  erroEl.hidden = false;
  erroEl.innerHTML = `<strong>${titulo}</strong><br>${dica}<br><small>Erro exato: ${e?.name || 'Erro'} — ${e?.message || e}</small>`;
}
function pararStream(){ streamAtual?.getTracks().forEach(t=>t.stop()); streamAtual = null; }
function esperarVideoPronto(){
  return new Promise((resolve, reject)=>{
    const limite = setTimeout(()=>reject(Object.assign(new Error('A câmera demorou demais pra responder.'),{name:'TimeoutError'})), 8000);
    const pronto = ()=>{ clearTimeout(limite); video.play().then(resolve).catch(resolve); };
    if (video.readyState >= 2 && video.videoWidth) pronto();
    else video.addEventListener('loadedmetadata', pronto, { once:true });
  });
}
async function abrirCamera(facing){
  if (!window.isSecureContext) throw Object.assign(new Error('A página não está em HTTPS (contexto seguro), então o navegador bloqueia a câmera.'),{name:'InsecureContextError'});
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('navigator.mediaDevices.getUserMedia não existe neste navegador.'),{name:'NotSupportedError'});
  const tentativas = [
    { video:{ width:{ideal:640}, height:{ideal:480}, frameRate:{ideal:24, max:30}, facingMode:{ideal:facing} }, audio:false },
    { video:{ width:{ideal:480}, height:{ideal:640}, frameRate:{ideal:24, max:30}, facingMode:{ideal:facing} }, audio:false },
    { video:{ facingMode:{ideal:facing} }, audio:false },
    { video:true, audio:false },
  ];
  let ultimoErro = null;
  for (const constraints of tentativas){
    try{
      pararStream();
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamAtual = stream; video.srcObject = stream;
      video.playsInline = true; video.muted = true; video.autoplay = true;
      await esperarVideoPronto();
      const settings = stream.getVideoTracks()[0]?.getSettings?.() || {};
      facingAtual = settings.facingMode || facing;
      espelhado = facingAtual !== 'environment';
      video.classList.toggle('sem-espelho', !espelhado);
      return stream;
    }catch(e){ ultimoErro = e; if (e?.name==='NotAllowedError' || e?.name==='SecurityError') break; }
  }
  throw ultimoErro || new Error('Não foi possível abrir a câmera.');
}
async function carregarIA(){
  marcarPasso('ia','ativo');
  statusEl.textContent = '📷 câmera aberta! carregando a IA das mãos…';
  let vision = null, fileset = null, erroCDN = null;
  for (const base of ['https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14',
                      'https://unpkg.com/@mediapipe/tasks-vision@0.10.14']){
    try{ vision = await import(base + '/vision_bundle.mjs');
         fileset = await vision.FilesetResolver.forVisionTasks(base + '/wasm'); break; }
    catch(e){ erroCDN = e; }
  }
  if (!vision || !fileset) throw erroCDN || new Error('Não foi possível baixar a IA das mãos.');
  const opcoes = delegate => ({
    baseOptions:{ modelAssetPath:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', delegate },
    runningMode:'VIDEO', numHands:2,
    minHandDetectionConfidence:.3, minHandPresenceConfidence:.3, minTrackingConfidence:.3 });
  try{ landmarker = await vision.HandLandmarker.createFromOptions(fileset, opcoes('GPU')); }
  catch(e){ landmarker = await vision.HandLandmarker.createFromOptions(fileset, opcoes('CPU')); }
  marcarPasso('ia','ok'); marcarPasso('pronto','ok'); btnRetry.hidden = true;
  statusEl.textContent = '◉ hologramas online — mostre a palma da mão';
}
async function iniciarCamera(facing = facingAtual){
  if (abrindoCamera) return;
  abrindoCamera = true; btnCamera.disabled = true;
  erroEl.hidden = true; erroEl.classList.remove('flutuante');
  document.querySelector('.cartao').append(erroEl);
  passosEl.hidden = false;
  ['permissao','camera','ia','pronto'].forEach(p=>marcarPasso(p,''));
  marcarPasso('permissao','ativo');
  statusEl.textContent = '📷 pedindo permissão da câmera…';
  try{
    await abrirCamera(facing);                        // câmera primeiro: você aparece na hora
    marcarPasso('permissao','ok'); marcarPasso('camera','ok');
    inicio.hidden = true; controlesEl.hidden = false;
    statusEl.textContent = '📷 câmera aberta! você está na tela';
    try{ await carregarIA(); }
    catch(eIA){
      marcarPasso('ia','falhou'); btnRetry.hidden = false;
      statusEl.textContent = '📷 câmera aberta, mas a IA das mãos não carregou';
      document.querySelector('.palco').append(erroEl); erroEl.classList.add('flutuante');
      mostrarErro('Sua câmera abriu ✅, mas a IA das mãos falhou ao carregar.', eIA,
        'Confira a internet e toque em "Tentar de novo". Os hologramas continuam flutuando atrás deste aviso.');
      return;
    }
    if (!rodando){ rodando = true; requestAnimationFrame(loopCamera); }
  }catch(e){
    marcarPasso('permissao','falhou');
    inicio.hidden = false; controlesEl.hidden = true;
    const dicas = {
      NotAllowedError:'A câmera foi bloqueada. Toque no cadeado/ícone da câmera na barra do navegador, permita o acesso e tente de novo.',
      NotFoundError:'Nenhuma câmera foi encontrada neste aparelho. No PC, confira se a webcam está conectada/habilitada, ou use o celular.',
      NotReadableError:'A câmera está ocupada por outro aplicativo. Feche Zoom/Meet/OBS e tente de novo.',
      OverconstrainedError:'A câmera não aceitou a resolução pedida.',
      AbortError:'A abertura da câmera foi interrompida. Tente de novo.',
    };
    mostrarErro('Não consegui abrir a câmera.', e, dicas[e?.name] || 'Tente no Chrome atualizado, ou veja o modo demo sem câmera.');
    statusEl.textContent = 'sem câmera por enquanto';
  }finally{ abrindoCamera = false; btnCamera.disabled = false; }
}
const mini = document.createElement('canvas'), miniCtx = mini.getContext('2d');
let ultimaDeteccao = 0;
function loopCamera(agora){
  if (!rodando) return;
  if (agora - ultimaDeteccao >= 66 && video.readyState >= 2 && video.videoWidth){  // ~15/s, frame 256px
    ultimaDeteccao = agora;
    try{
      const esc = Math.min(1, 256 / Math.max(video.videoWidth, video.videoHeight));
      mini.width = Math.max(2, Math.round(video.videoWidth*esc));
      mini.height = Math.max(2, Math.round(video.videoHeight*esc));
      miniCtx.drawImage(video, 0, 0, mini.width, mini.height);
      const maos = (landmarker.detectForVideo(mini, agora).landmarks || []).map(analisarMao);
      processarGestos(maos, agora);
      if (!maos.length && !arrastando) statusEl.textContent = '◉ procurando suas mãos… mostre a palma';
    }catch(e){ /* quadro pulado */ }
  }
  requestAnimationFrame(loopCamera);
}

// ---------- mouse/toque: clicar expande, arrastar move ----------
let ponteiro = null;
function painelEm(nx, ny){
  for (let i=paineis.length-1;i>=0;i--){ const p=paineis[i];
    if (nx>p.x && nx<p.x+p.w*escalaGlobal && ny>p.y && ny<p.y+p.h*escalaGlobal) return p; }
  return null;
}
tela.addEventListener('pointerdown', e=>{
  if (expandidoId || !inicio.hidden) return;
  const nx = e.clientX/innerWidth, ny = e.clientY/innerHeight;
  const p = painelEm(nx,ny);
  ponteiro = { x0:nx, y0:ny, t:performance.now(), painel:p, dx:p?p.x-nx:0, dy:p?p.y-ny:0, moveu:0 };
});
tela.addEventListener('pointermove', e=>{
  if (!ponteiro?.painel) return;
  const nx = e.clientX/innerWidth, ny = e.clientY/innerHeight;
  ponteiro.moveu = Math.max(ponteiro.moveu, Math.hypot(nx-ponteiro.x0, ny-ponteiro.y0));
  if (ponteiro.moveu > .02){ ponteiro.painel.x = clamp(nx+ponteiro.dx,-.1,.92); ponteiro.painel.y = clamp(ny+ponteiro.dy,.04,.9); }
});
tela.addEventListener('pointerup', ()=>{
  if (!ponteiro) return;
  const foiClique = ponteiro.painel && ponteiro.moveu < .02 && performance.now()-ponteiro.t < 600;
  const id = ponteiro.painel?.id; ponteiro = null;
  if (foiClique) expandirPainel(id);
});

// ---------- modo demo: mãos sintéticas comandando (QA/prévia) ----------
function maoSintetica(cx, cy, dedos, pinch = false){
  const s = .15, lm = new Array(21);
  lm[0] = { x:cx, y:cy + s };
  const bases = { indicador:-.55, medio:-.18, anelar:.18, mindinho:.55 };
  const indices = { indicador:5, medio:9, anelar:13, mindinho:17 };
  for (const nome of Object.keys(bases)){
    const bx = cx + bases[nome]*s, by = cy, i = indices[nome];
    lm[i] = { x:bx, y:by };
    if (dedos[nome]){ lm[i+1]={x:bx,y:by-s*.55}; lm[i+2]={x:bx,y:by-s*1.0}; lm[i+3]={x:bx,y:by-s*1.35}; }
    else { lm[i+1]={x:bx,y:by-s*.4}; lm[i+2]={x:bx,y:by-s*.12}; lm[i+3]={x:bx,y:by+s*.18}; }
  }
  if (pinch){ // polegar encosta na ponta do indicador
    lm[1]={x:cx-s*.5,y:cy+s*.5}; lm[2]={x:cx-s*.75,y:cy}; lm[3]={x:cx-s*.62,y:cy-s*.85};
    lm[4]={x:lm[8].x+.012,y:lm[8].y+.01};
  } else if (dedos.polegar){
    lm[1]={x:cx-s*.5,y:cy+s*.5}; lm[2]={x:cx-s*.85,y:cy+s*.1}; lm[3]={x:cx-s*1.05,y:cy-s*.35}; lm[4]={x:cx-s*1.15,y:cy-s*.8};
  } else {
    lm[1]={x:cx-s*.45,y:cy+s*.55}; lm[2]={x:cx-s*.35,y:cy+s*.25}; lm[3]={x:cx-s*.1,y:cy+s*.3}; lm[4]={x:cx+s*.15,y:cy+s*.35};
  }
  return lm;
}
const ABERTA = { polegar:true, indicador:true, medio:true, anelar:true, mindinho:true };
const PINCH = { polegar:false, indicador:true, medio:true, anelar:true, mindinho:true };
function cenaDemo(t){
  // roteiro em loop de 14s: palma+cubo -> pinch arrasta painel -> duas mãos zoom -> varrer
  const u = t % 14;
  if (u < 3.5) return [maoSintetica(.5 + Math.sin(u*1.4)*.06, .62, ABERTA)];                    // cubo sobre a palma
  if (u < 7){ const k = (u-3.5)/3.5;                                                            // pinch no painel CLOCK e arrasta
    return [maoSintetica(lerp(.18,.38,k), lerp(.72,.44,k), PINCH, k>.12 && k<.92)]; }
  if (u < 10.5){ const k = (u-7)/3.5, d = lerp(.13,.34,Math.sin(k*Math.PI));                    // duas mãos afastando
    return [maoSintetica(.5-d,.6,ABERTA), maoSintetica(.5+d,.6,ABERTA)]; }
  const k = (u-10.5)/3.5;                                                                       // varrer rápido
  return [maoSintetica(lerp(.78,.22,Math.min(1,k*2.4)), .55, ABERTA)];
}
let demoInicio = 0, ultimaDemo = 0;
function loopDemo(agora){
  if (!demoInicio) demoInicio = agora;
  const t = (agora - demoInicio)/1000 + (parseFloat(params.get('t')||'0')||0);
  if (agora - ultimaDemo >= 66){ ultimaDemo = agora;
    processarGestos(cenaDemo(t).map(analisarMao), agora); }
  requestAnimationFrame(loopDemo);
}

btnCamera.addEventListener('click', ()=>iniciarCamera(facingAtual));
btnTrocar.addEventListener('click', ()=>iniciarCamera(facingAtual==='environment' ? 'user' : 'environment'));
btnRetry.addEventListener('click', ()=>iniciarCamera(facingAtual));
$('btn-guia').addEventListener('click', ()=>{ inicio.hidden = !inicio.hidden; });
$('btn-reset').addEventListener('click', ()=>{ resetPaineis(); cubo.x=.5; cubo.y=.42; cubo.solto=false;
  statusEl.textContent = '⌂ painéis recentralizados'; });
document.getElementById('btn-demo').addEventListener('click', ()=>{
  inicio.hidden = true; controlesEl.hidden = false; demoFundo = true;
  statusEl.textContent = '🎬 modo demo — mãos animadas comandando os hologramas';
  requestAnimationFrame(loopDemo);
});
if (demo) document.getElementById('btn-demo').click();
if (params.get('expandir')) setTimeout(()=>expandirPainel(params.get('expandir')), 600);
