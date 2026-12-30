// Settings-only helpers. Search is built from static labels and synonyms,
// never from a user's wallpaper names, credentials, diagnostics or messages.
(() => {
  'use strict';
  const icons={
    '主题':'look','材质':'layers','颜色来源':'color','颜色角色':'blend','聊天消息':'chat','会话列表':'list',
    '输入框':'edit','输入框按钮':'apps','窗口按钮':'maximizeApp','右键菜单':'queue','左侧边栏':'layout','经典底栏':'apps',
    '文字':'text','消息文字层级':'size','昵称文字阴影':'shadow','诊断':'diag'
  };
  const entries=[
    ['look','主题','明暗主题','跟随 QQ 亮色 暗色 白天 夜间 外观'],
    ['look','材质','材质模糊','毛玻璃 模糊程度 磨砂','[data-liuli-material=blur]'],
    ['look','材质','不透明度','透明 玻璃','[data-liuli-material=opacity]'],
    ['look','材质','泛光与阴影','边缘 亮度 玻璃卡片','[data-liuli-material=glow]'],
    ['look','材质','亮色与暗色遮罩','壁纸 遮罩颜色 蒙层','[data-liuli-material=dimLight]'],
    ['look','材质','重置材质与主题','恢复 全部默认','[data-ll-reset]'],
    ['wallpaper','','当前壁纸','图片 视频 导入 更换 裁剪 拉伸 填充 适应','.liuli-wall-current'],
    ['wallpaper','','壁纸调节','清晰度 滤镜 饱和度 亮度 模糊 播放速度 倍速','.liuli-wall-tuning'],
    ['wallpaper','','我的壁纸','本地壁纸库 图片 视频 收藏 自定义 播放列表 批量 导入 顺序 轮换','.liuli-library'],
    ['wallpaper','','Wallpaper Engine','小红车 显示器 自动同步 随机 换图 列表','.liuli-we'],
    ['wallpaper','','视频播放设置','后台 失焦 暂停 继续 滚动 全屏 最大化 休眠 按显示器 音频 最小化','.liuli-playback'],
    ['wallpaper','','应用规则','进程 游戏 全屏 排除 例外 暂停','.liuli-play-rules'],
    ['wallpaper','','网络壁纸','接口 API 在线 URL 定时 更换 随机 HTTPS','.liuli-remote-wp'],
    ['color','颜色来源','主题取色','壁纸取色 自定义颜色 色轮 色值 HEX 派生配色'],
    ['color','颜色角色','颜色角色','强调色 选中项 气泡 文字 主色 对方 自己'],
    ['layout','聊天消息','聊天气泡','样式 TG 原版 TIM','[data-liuli-setting=chatStyle]'],
    ['layout','聊天消息','头像与昵称位置','消息开头 末尾 气泡内 标签','[data-liuli-setting=avatarPosition]'],
    ['layout','聊天消息','滚动时间提示','消息时间 时间戳','[data-liuli-setting=scrollTime]'],
    ['layout','聊天消息','气泡大小与最大宽度','缩放 间距 语音 留白','[data-liuli-setting=bubbleScale]'],
    ['layout','聊天消息','隐藏昵称与身份标签','始终隐藏昵称 隐藏非文字消息 图片 QQ 原生表情 表情包 群头衔 等级 管理员 省略','[data-liuli-setting=hideAllNames]'],
    ['layout','会话列表','置顶与会话列表','折叠 分组 强调色 选中会话 空会话 QQ 图标'],
    ['layout','输入框','输入框布局','浮动 原版 TG 输入栏'],
    ['layout','输入框按钮','输入框按钮','工具栏 排序 表情 快捷按钮'],
    ['layout','左侧边栏','左侧导航栏','导航 固定 自动隐藏 底部快捷入口 更多'],
    ['layout','窗口按钮','标题栏和窗口按钮','提示 边缘 唤出 关闭 最大化'],
    ['layout','右键菜单','右键菜单','紧凑 右击 排序'],
    ['text','文字','字体与 Markdown','默认字体 自定义字体 渲染 公式'],
    ['text','消息文字层级','消息字号','正文 字体大小 昵称 头衔 标签'],
    ['text','昵称文字阴影','昵称文字阴影','自定义 阴影 颜色 角度 透明度'],
    ['diag','诊断','运行状态与诊断包','错误 日志 导出 截图 版本 文件夹'],
    ['wallpaper','','迷你窗跟随聊天壁纸','迷你窗口 小窗 摸鱼 背景 透明度 壁纸模糊度 mini','[data-liuli-setting=miniWindowWallpaper]'],
    ['layout','经典底栏','自定义经典底栏','经典模式导航栏 底部导航栏 排序 常驻 收起 隐藏 按钮 联系人 更多']
  ];
  const ui=()=>window.LiuliWallpaperUI;
  const make=(tag,cls,text)=>{
    const node=document.createElement(tag);
    node.className=cls;
    if(text)node.textContent=text;
    return node;
  };
  function decorateSummary(header,title) {
    const mark=make('span','liuli-setting-mark');
    mark.innerHTML=ui().icon(icons[title]||'apps',19);
    header.prepend(mark);
    header.insertAdjacentHTML('beforeend',ui().icon('down',16));
  }
  function jump(page,section,selector) {
    let target=selector&&page.querySelector(selector);
    if(!target||target.hidden)target=section&&[...page.querySelectorAll('[data-section]')].find(node=>node.dataset.section===section);
    if(!target)target=page.querySelector('.liuli-wall-current')||page.firstElementChild;
    if(!target)return;
    for(let node=target;node&&node!==page;node=node.parentElement) {
      if(node.tagName==='DETAILS')node.open=true;
    }
    if(target.closest('[hidden]'))target=target.closest('.liuli-section')||target;
    if(target.matches('input[type=range]'))target=target.closest('.liuli-field')||target;
    queueMicrotask(()=>{
      if(!target.isConnected || page.hidden)return;
      const head=target.matches('details')?target.querySelector('summary'):target;
      const focus=head?.matches('summary,button,input,select')?head:
        head?.querySelector('button:not([disabled]),input:not([type=hidden],[disabled]),select:not([disabled])');
      focus?.focus({preventScroll:true});
      // Only the tab body should move. Scrolling QQ's outer view as well
      // strands the tabs above a wheel boundary the user cannot cross.
      const block=target.getBoundingClientRect().height>page.clientHeight*.6?'start':'center';
      target.scrollIntoView({block,behavior:'instant',container:'nearest'});
      head?.classList.add('liuli-jump-focus');
      setTimeout(()=>head?.classList.remove('liuli-jump-focus'),1400);
    });
  }
  function shortcuts(page) {
    const nav=make('nav','liuli-section-links');
    nav.setAttribute('aria-label','布局分组');
    for(const label of ['聊天消息','会话列表','输入框','输入框按钮','经典底栏','左侧边栏','窗口按钮','右键菜单']){
      const b=make('button','',label);
      b.type='button';
      b.addEventListener('click',()=>jump(page,label));
      nav.append(b);
    }
    page.prepend(nav);
  }
  function toolbar(container,bar,tabs,pages,show){
    const trigger=make('button','liuli-find-open');
    trigger.type='button';
    trigger.innerHTML=ui().icon('search',17)+'<span>搜索设置</span><kbd>Ctrl K</kbd>';
    trigger.setAttribute('aria-label','搜索琉璃设置');
    trigger.title='搜索琉璃设置 (Ctrl + K)';
    trigger.setAttribute('aria-haspopup','dialog');
    const row=make('div','liuli-settings-top');
    bar.before(row);
    row.append(bar,trigger);
    const dialog=make('dialog','liuli-find-dialog');
    dialog.setAttribute('aria-label','搜索琉璃设置');
    const head=make('div','liuli-find-row');
    head.innerHTML=ui().icon('search',20);
    const input=make('input','liuli-find-input');
    input.type='search';
    input.autocomplete='off';
    input.placeholder='搜索壁纸、导航、昵称…';
    input.setAttribute('aria-label','输入设置关键词');
    const close=make('button','liuli-find-close');
    close.type='button';
    close.innerHTML=ui().icon('close',16);
    close.setAttribute('aria-label','关闭搜索');
    close.onclick=()=>dialog.close();
    const results=make('div','liuli-find-results');
    const title=make('div','liuli-find-count');
    title.setAttribute('role','status');
    const footer=make('div','liuli-find-hints','↑ ↓ 选择　 Enter 打开　 Esc 关闭');
    head.append(input,close);
    dialog.append(head,title,results,footer);
    container.append(dialog);
    let selected=0;
    function choose(index) {
      const rows=results.querySelectorAll('button');
      if(!rows.length)return;
      selected=(index+rows.length)%rows.length;
      rows.forEach((b,i)=>b.classList.toggle('is-chosen',i===selected));
      rows[selected].scrollIntoView({block:'nearest',container:'nearest'});
    }
    function find() {
      const words=input.value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
      const rows=words.length?entries.filter(([key,section,name,hint])=>{
        const indexed=[section,name,hint,tabs.find(t=>t.key===key).label].join(' ').toLocaleLowerCase();
        return words.every(word=>indexed.includes(word));
      }):[entries[8],entries[10],entries[17],entries[23],entries[26],entries[1]];
      title.textContent=words.length?rows.length+' 个匹配项':'常用设置';
      results.replaceChildren();
      if(!rows.length)results.append(make('p','liuli-find-empty','没找到相关设置，试试更短的关键词'));
      for(const [key,section,name,,selector] of rows){
        const b=make('button','liuli-find-result');
        b.type='button';
        const t=tabs.find(t=>t.key===key);
        b.innerHTML=ui().icon(key,17);
        b.append(make('span','',name),make('small','',t.label));
        b.addEventListener('click',()=>{
          dialog.close();
          show(key);
          jump(pages[key],section,selector);
        });
        results.append(b);
      }
      choose(0);
    }
    function open() {
      if(dialog.open)return;
      input.value='';
      dialog.showModal();
      find();input.focus();
    }
    trigger.onclick=open;
    input.addEventListener('input',find);
    input.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      if(e.key==='Enter'){e.preventDefault();results.querySelector('.is-chosen')?.click()}
      else if(['ArrowDown','ArrowUp'].includes(e.key)){
        e.preventDefault();choose(selected+(e.key==='ArrowDown'?1:-1));
      }
    });
    const hotkey=e=>{
      if(!container.isConnected){window.removeEventListener('keydown',hotkey,true);return}
      if(!e.ctrlKey||e.altKey||e.shiftKey||e.key?.toLowerCase()!=='k'||!container.offsetWidth||
        document.querySelector('dialog[open]'))return;
      e.preventDefault();e.stopPropagation();open();
    };
    window.addEventListener('keydown',hotkey,true);
  }
  function modeTile(button,mode,label){
    button.classList.add('liuli-mode-tile');
    button.dataset.mode=mode;
    const inner='<span class="liuli-mode-mini"><i></i><b></b><em></em></span>';
    const row=make('span','liuli-mode-caption');
    row.innerHTML=ui().icon(mode==='auto'?'look':mode==='dark'?'sleep':'sun',15);
    row.append(document.createTextNode(label));
    row.insertAdjacentHTML('beforeend',ui().icon('check',14));
    button.innerHTML=inner;
    button.append(row);
  }
  function preview(page){
    const block=page.querySelector('[data-section="消息文字层级"] .liuli-section__body');
    if(!block)return;
    const sample=make('div','liuli-font-demo');
    sample.setAttribute('aria-label','消息字号预览');
    sample.innerHTML='<span class="liuli-demo-avatar">'+ui().icon('mountain',22)+'</span>'+
      '<div><div class="liuli-demo-caption"><span>青屿</span><small>群主</small></div>'+
      '<div class="liuli-demo-bubble">今天的云很像一片海。</div></div>';
    block.prepend(sample);
  }
  function decorate(page,key) {
    if(key==='layout')shortcuts(page);
    if(key==='text')preview(page);
    for(const field of page.querySelectorAll('.liuli-field')) {
      const label=field.querySelector('.liuli-field__label'), range=field.querySelector('input[type=range]');
      if(label&&range&&!range.hasAttribute('aria-label'))range.setAttribute('aria-label',label.textContent.trim());
    }
    for(const group of page.querySelectorAll('.liuli-mode-row > .liuli-seg')) {
      const label=group.previousElementSibling?.textContent.trim();
      if(!label)continue;
      group.setAttribute('role','group');group.setAttribute('aria-label',label);
    }
  }
  window.LiuliSettingsTools={toolbar,decorate,decorateSummary,modeTile};
})();
