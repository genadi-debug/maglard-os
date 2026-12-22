if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{});
let checking=false;
async function checkRevision(){
  if(document.hidden || checking)return;
  checking=true;
  try{
    const response=await fetch('/revision',{cache:'no-store'});
    if(response.status===403){location.replace('/open');return;}
    if(response.ok && (await response.json()).revision!==document.querySelector('meta[name="board-revision"]').content)location.reload();
  }catch{}finally{checking=false;}
}
setInterval(checkRevision,60000);
document.addEventListener('visibilitychange',checkRevision);

const sync = document.querySelector('#syncNow[data-live-refresh]');
if (sync) {
  const snapshot = JSON.parse(document.getElementById('hourly-source-data').textContent);
  const note = document.querySelector('#syncTimes + small');
  const message = document.createElement('small');
  message.setAttribute('role','status');
  note.after(message);
  let state = 'ready';
  function feedback() {
    const ru = document.documentElement.lang === 'ru';
    const s = snapshot.manualRefresh;
    const say = (he,rus) => ru ? rus : he;
    note.textContent = say('הרענון מושך לוחות וסטטוסים של קריאות ישירות מ־Planfix. מועדי הבדיקה של הגיליונות מוצגים בנפרד.',
      'Кнопка обновляет доски и статусы обращений из Planfix. Время проверки таблиц указано отдельно.');
    const messages = {
      pending:say('מתבצעת משיכה מ־Planfix…','Загрузка из Planfix…'),
      error:say('המשיכה נכשלה. מוצגים הנתונים המאומתים האחרונים.','Не удалось обновить. Показаны последние проверенные данные.'),
      wait:say('בוצעה בקשת רענון לאחרונה. אפשר לנסות שוב בעוד חצי דקה.','Недавно отправлен запрос. Повторите через полминуты.')
    };
    message.textContent = messages[state] || (s ? say(
      'בדיקת Planfix בשעון ישראל · '+s.at+' · לוחות '+s.boards+'/4 · סטטוסים של קריאות '+s.statuses,
      'Проверка Planfix по времени Израиля · '+s.at+' · доски '+s.boards+'/4 · статусы обращений '+s.statuses)
      + (s.failed?.length ? say(' · עדכון חלקי',' · частичное обновление') : '') : '');
  }
  new MutationObserver(feedback).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  feedback();
  // Overlay only the status; bot timestamps and previously verified fields keep their own provenance.
  if (snapshot.liveCallStatuses && typeof botCallRow === 'function') {
    const original = botCallRow;
    botCallRow = function(pair) {
      const row = original(pair), recent = snapshot.liveCallStatuses[pair[1]];
      if (recent && recent.at === pair[0]) {
        row.status = recent.status;
        row.details += ' · Planfix '+recent.checkedAt;
      }
      return row;
    };
  }
  sync.addEventListener('click',async event => {
    event.preventDefault();
    if(state==='pending')return;
    state='pending'; sync.setAttribute('aria-busy','true'); feedback();
    try {
      const result = await fetch('/refresh',{method:'POST',headers:{'X-Dashboard-Refresh':'1'},cache:'no-store'});
      if(result.status===403){location.assign('/open');return;}
      if(result.ok && (await result.json()).at){location.reload();return;}
      state=result.status===429?'wait':'error';
    } catch { state='error'; }
    sync.removeAttribute('aria-busy');feedback();
  });
}
