(() => {
  'use strict';
  const actions = { play:'保持运行', monitor:'按显示器暂停', pause:'暂停所有', stop:'停止（释放内存）' };
  const conditions = [
    ['focus', '其他应用获得焦点时', 'focusApp', '位于前台'],
    ['maximized', '其他应用最大化时', 'maximizeApp', '窗口最大化'],
    ['fullscreen', '其他应用全屏时', 'expand', '进入全屏'],
    ['audio', '其他应用播放音频时', 'sound', '播放音频'],
    ['sleep', '显示器休眠或锁屏时', 'sleep'],
    ['hidden', 'QQ 最小化或隐藏时', 'minimizeApp']
  ];
  const choices = key => Object.entries(actions).filter(([id]) =>
    id !== 'monitor' || ['focus','maximized','fullscreen'].includes(key));
  const reasons = { focus:'其他应用在前台', maximized:'窗口最大化', fullscreen:'其他应用全屏',
    audio:'正在播放音频', sleep:'显示器休眠', hidden:'QQ 已隐藏' };
  function node(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  }
  function mount(parent) {
    const ui = window.LiuliWallpaperUI, policy = window.LiuliPlaybackPolicy, model = window.LiuliPlayback;
    const box = node('details','liuli-wall-card liuli-playback');
    parent.append(box);
    box.innerHTML = '<summary class="liuli-wall-heading"><span class="liuli-wall-mark">'+
      ui.icon('playRules',21)+'</span><strong>视频播放设置</strong><span class="liuli-play-state"></span>'+
      ui.icon('down',16)+'</summary><div class="liuli-play-body"></div>';
    const body = box.querySelector('.liuli-play-body'), state = box.querySelector('.liuli-play-state');
    const feedback = node('div','liuli-play-feedback');
    feedback.setAttribute('role','status');
    const msg = (text, isError = false) => {
      feedback.dataset.tone = isError ? 'error' : '';
      feedback.textContent = text;
    };
    const button = (label,glyph,fn) => {
      const b = node('button','liuli-play-action');
      b.type = 'button';
      ui.button(b,glyph,label);
      b.addEventListener('click',fn);
      return b;
    };
    const addOptions = (select, list, value) => {
      select.replaceChildren(...list.map(([id,name]) => new Option(name,id,false,id===value)));
      if (list.some(([id]) => id===value)) select.value = value;
    };
    function dropdown(label, list, value) {
      const wrap = node('div','liuli-wall-select'), select = node('select');
      select.setAttribute('aria-label',label);
      addOptions(select, list, value);
      wrap.append(select);
      wrap.insertAdjacentHTML('beforeend',ui.icon('down',15));
      return wrap;
    }
    const intro = node('div','liuli-play-intro');
    intro.append(node('span','','本地和小红车视频通用'), button('恢复默认','reset',()=>{
      if (update({ ...policy.normalize(), rules:model.read().rules })) msg('已恢复默认播放设置，保留应用规则');
    }));
    body.append(intro);
    const fields = new Map();
    for (const [key,title,icon] of conditions) {
      const row = node('label','liuli-play-item');
      row.innerHTML = '<span>'+ui.icon(icon,17)+title+'</span>';
      const wrap = dropdown(title,choices(key),model.read()[key]), select = wrap.firstElementChild;
      fields.set(key,select);
      select.dataset.when = key;
      select.addEventListener('change',()=>update({[key]:select.value}));
      row.append(wrap);
      body.append(row);
    }
    const scrolling = node('div','liuli-play-item liuli-play-scroll');
    scrolling.innerHTML = '<span>'+ui.icon('scrollList',17)+'滚动消息或会话时短暂停播</span>'+ui.switchMarkup('滚动时暂停视频壁纸');
    const scroll = scrolling.querySelector('input');
    scroll.onchange = () => update({scroll:scroll.checked});
    body.append(scrolling);
    const rules = node('details','liuli-play-rules');
    rules.innerHTML = '<summary class="liuli-play-item"><span>'+ui.icon('apps',17)+
      '应用规则<small></small></span><span class="liuli-edit-rules">编辑'+ui.icon('down',14)+'</span></summary>';
    const ruleList = node('div','liuli-rule-list');
    const form = node('form','liuli-rule-form');
    const exe = node('input');
    exe.placeholder = '程序名，如 game.exe';
    exe.setAttribute('aria-label','应用程序名');
    exe.autocomplete = 'off';
    exe.maxLength = 255;
    exe.spellcheck = false;
    const whenField = dropdown('触发条件',conditions.filter(c=>c[3]).map(c=>[c[0],c[3]]),'fullscreen');
    const actField = dropdown('应用专属动作',choices('fullscreen'),'pause');
    const when = whenField.firstElementChild, action = actField.firstElementChild;
    when.onchange = () => addOptions(action,choices(when.value),action.value==='monitor'&&when.value==='audio'?'pause':action.value);
    const add = node('button','liuli-btn liuli-btn--primary','添加规则');
    add.type = 'submit';
    let edited;
    const cancel = button('取消','close',clearForm);
    const commands = node('div','liuli-rule-buttons');
    commands.append(cancel,add);
    form.append(exe,whenField,actField,commands);
    const error = node('div','liuli-play-feedback');
    error.dataset.tone = 'error';
    error.setAttribute('role','alert');
    function clearForm() {
      edited = null;
      exe.value = '';
      exe.removeAttribute('aria-invalid');
      error.textContent = '';
      cancel.hidden = true;
      add.textContent = '添加规则';
    }
    const identity = r => r.app + ':' + r.when;
    function renderRules(rows) {
      rules.querySelector('small').textContent = rows.length ? rows.length + ' 条' : '';
      ruleList.replaceChildren();
      for (const row of rows) {
        const item = node('div','liuli-app-rule');
        const title = node('strong','',row.app);
        title.title = row.app;
        const subtitle = conditions.find(c=>c[0]===row.when)[3] + ' · ' + actions[row.action];
        const desc = node('div');
        desc.append(title,node('span','',subtitle));
        const edit = button('编辑','edit',()=>{
          edited = identity(row);
          exe.value = row.app;
          when.value = row.when;
          addOptions(action,choices(row.when),row.action);
          add.textContent = '保存规则';
          cancel.hidden = false;
          error.textContent = '';
          exe.focus();
        });
        const drop = button('移除','remove',()=>{
          const current = model.read();
          if (update({rules:current.rules.filter(x=>identity(x)!==identity(row))})) {
            if (edited===identity(row)) clearForm();
            msg('已移除 '+row.app+' 的规则');
          }
        });
        for (const [b,label] of [[edit,'编辑'],[drop,'移除']]) {
          b.setAttribute('aria-label',label+' '+row.app+' '+subtitle);
          b.title = label;
          b.lastChild.remove();
        }
        item.append(desc,edit,drop);
        ruleList.append(item);
      }
    }
    clearForm();
    form.onsubmit = e => {
      e.preventDefault();
      const row = {app:policy.normalizeApp(exe.value),when:when.value,action:action.value};
      const rows = model.read().rules;
      const pos = edited ? rows.findIndex(r=>identity(r)===edited) : -1;
      let text = '';
      if (!row.app) text = '请输入程序文件名，例如 game.exe，无需输入路径';
      else if (edited && pos<0) text = '这条规则已在其他窗口移除，请取消后重新添加';
      else if (rows.some((r,i)=>i!==pos&&identity(r)===identity(row))) text = '此程序已有相同条件，请编辑已有规则';
      else if (pos<0 && rows.length>=policy.MAX_RULES) text = '最多添加 '+policy.MAX_RULES+' 条应用规则';
      if (text) {
        exe.setAttribute('aria-invalid','true');
        error.textContent = text;
        exe.focus();
        return;
      }
      if (pos<0) rows.push(row);
      else rows[pos]=row;
      if (update({rules:rows})) { clearForm(); msg('已保存 '+row.app+' 的规则'); }
    };
    form.addEventListener('keydown',e=>{
      if (e.key==='Escape' && (edited || exe.value)) {
        e.preventDefault();e.stopPropagation();clearForm();
      }
    });
    rules.append(ruleList,form,error,node('p','liuli-play-note','同一程序优先采用更具体的规则。只匹配本机程序名，不读取窗口标题或录制音频。'));
    const support = node('div','liuli-play-feedback');
    support.dataset.tone = 'error';
    body.append(rules,feedback,support,node('p','liuli-play-note','按显示器暂停仅在应用与 QQ 主窗口同屏时生效。暂停保留当前帧，停止会释放视频内存，恢复时从头播放。'));
    let cached = '';
    function update(changes) {
      try { msg('');model.save({...model.read(),...changes});return true; }
      catch (e) { refresh();msg(e.message,true);return false; }
    }
    function refresh() {
      const cfg = model.read(), live = model.status();
      for (const [k,el] of fields) el.value = cfg[k];
      scroll.checked = cfg.scroll;
      const rows = JSON.stringify(cfg.rules);
      if (cached!==rows) { renderRules(cfg.rules); cached=rows; }
      const label = live?.action==='pause'?'已暂停':live?.action==='stop'?'已停止':'允许播放';
      state.textContent = live?.active ? label+(live.reason!=='none'?' · '+(live.rule?'应用规则':reasons[live.reason]||''):'') :
        '失焦时'+actions[cfg.focus];
      state.dataset.status = live?.active ? live.action : 'idle';
      support.textContent = !live?.active ? '' : live.degraded ? '系统状态检测不可用，仍可按窗口焦点和最小化状态控制播放。' :
        live.audioUnavailable ? '无法检测其他应用的声音，其他条件仍生效。' :
        live.displayUnavailable ? '显示器电源检测不可用，仍可检测锁屏和电脑休眠。' : '';
    }
    const release = model.subscribe(refresh);
    box.addEventListener('toggle',()=>{if(box.open)model.requestStatus()});
    const unmount = new MutationObserver(()=>{
      if (box.isConnected) return;
      release();unmount.disconnect();
    });
    unmount.observe(parent,{childList:true});
    refresh();
    model.requestStatus();
    return box;
  }
  window.LiuliPlaybackUI = {mount};
})();
