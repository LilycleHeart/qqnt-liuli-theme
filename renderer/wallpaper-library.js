// A single browser for local copies and read-only Wallpaper Engine references.
// Catalogs and original media are requested only after the user opens a source.
(() => {
  'use strict';
  const PAGE = 12;
  const titles = { local:'本地', engine:'小红车', favorites:'收藏', sets:'播放列表' };
  const types = { image:'图片', video:'视频', scene:'场景', web:'网页', preset:'预设', missing:'不可用' };
  const policy = ['title','fit','area','brightness','blur','saturation','speed'];
  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  const size = value => value >= 1048576 ? (value/1048576).toFixed(1)+' MB' : Math.ceil(value/1024)+' KB';
  const keyOf = row => 'local:'+row.id;
  function mount(parent,{read,rotation,engine,attach,toast}) {
    const ui = window.LiuliWallpaperUI;
    const db = window.LiuliWallpaperStore, lists = window.LiuliWallpaperLists;
    const catalog = window.LiuliWallpaperCatalog.create();
    const host = el('details','liuli-wall-card liuli-library');
    const controls = parent.querySelector('.liuli-wall-current');
    const summary = el('summary','liuli-wall-heading');
    summary.innerHTML = '<span class="liuli-wall-mark">'+ui.icon('collection',20)+'</span><strong>我的壁纸</strong>'+
      '<span class="liuli-shelf-desc"></span><span class="liuli-shelf-link">浏览</span>'+ui.icon('down',16);
    const body = el('div','liuli-shelf-body');
    host.append(summary,body);
    parent.append(host);
    let source = 'local', listId = '', page = 0, view = 'grid', batch = false;
    let screen = engine.read()?.monitor || 0, origin = 'library', generation=0, loading = false;
    let entries = [], local = [], playlists = [], screens = 1, lookup = new Map();
    let taking = false, drag, currentKey, noticeTimer;
    const selected = new Set();
    const layoutKey='liuli-wallpaper-library-view';
    try { if (localStorage.getItem(layoutKey)==='list') view='list'; } catch {}
    const section = el('div','liuli-shelf-nav');
    const tabs = el('div','liuli-shelf-tabs');
    tabs.setAttribute('role','group');
    tabs.setAttribute('aria-label','浏览壁纸来源');
    const sub = el('div','liuli-shelf-sub');
    const commands = el('div','liuli-shelf-commands');
    const shelf = el('div','liuli-shelf-grid');
    const bar = el('div','liuli-shelf-tools');
    const message = el('div','liuli-shelf-message');
    message.setAttribute('role','status');
    const pager = el('div','liuli-shelf-pages');
    const batchBar = el('div','liuli-shelf-batch');
    const rotationBar = el('div','liuli-rotation');
    const dialogue = el('dialog','liuli-shelf-dialog');
    const fileInput = el('input');
    fileInput.type='file';
    fileInput.multiple=true;
    fileInput.hidden=true;
    fileInput.accept='image/png,image/jpeg,image/webp,image/avif,image/bmp,image/gif,video/mp4,video/webm';
    fileInput.setAttribute('aria-label','批量导入本地壁纸');
    fileInput.addEventListener('change',()=>{
      const files=[...fileInput.files];
      fileInput.value='';
      if (files.length) importFiles(files);
    });
    const folderInput=fileInput.cloneNode();
    folderInput.setAttribute('webkitdirectory','');
    folderInput.setAttribute('aria-label','导入壁纸文件夹');
    folderInput.addEventListener('change',()=>{
      const files=[...folderInput.files].filter(f=>/\.(?:png|jpe?g|gif|webp|bmp|avif|webm|mp4)$/i.test(f.name));
      folderInput.value='';
      if(files.length)importFiles(files);
      else tell('所选文件夹中没有支持的图片或视频',true);
    });
    body.append(section,sub,bar,batchBar,message,shelf,pager,rotationBar,fileInput,folderInput,dialogue);
    let previewUrl='';
    function releasePreview() {
      const video=dialogue.querySelector('video');
      if(video){video.pause();video.removeAttribute('src');video.load()}
      if(previewUrl)URL.revokeObjectURL(previewUrl);
      previewUrl='';
    }
    dialogue.addEventListener('close',()=>{if(!dialogue.open)releasePreview()});
    function tell(text, error=false) {
      clearTimeout(noticeTimer);
      message.dataset.tone=error?'error':'info';
      message.textContent=text;
      if (text&&!error) noticeTimer=setTimeout(()=>{message.textContent='';},4500);
    }
    const errorText = err => err?.message || '操作未完成，请重试';
    const attempt = fn => async e=>{
      try { await fn(e); } catch(err) {
        if (dialogue.open) warn(errorText(err));
        else tell(errorText(err),true);
      }
    };
    function button(label,icon,fn,style='soft',compact=false) {
      const b=el('button','liuli-shelf-btn liuli-shelf-'+style);
      b.type='button';
      if(icon) ui.button(b,icon,label,compact);
      else b.textContent=label;
      if(compact)b.classList.add('liuli-shelf-square');
      b.addEventListener('click',attempt(fn));
      return b;
    }
    function select(label,values,current,onchange) {
      const wrap=el('div','liuli-wall-select'), s=el('select');
      s.setAttribute('aria-label',label);
      for(const [id,title] of values) s.add(new Option(title,id,false,String(id)===String(current)));
      s.addEventListener('change',attempt(()=>onchange(s.value)));
      wrap.append(s);
      wrap.insertAdjacentHTML('beforeend',ui.icon('down',14));
      return wrap;
    }
    function dialogStart(title) {
      releasePreview();
      if (dialogue.open) dialogue.close();
      const header=el('div','liuli-shelf-dialog-head');
      const h=el('h3','',title);
      header.append(h,button('关闭','close',()=>dialogue.close(),'plain',true));
      dialogue.setAttribute('aria-label',title);
      dialogue.replaceChildren(header);
    }
    function dialogShow() {
      const err=el('div','liuli-shelf-error');
      err.setAttribute('role','alert');
      dialogue.append(err);
      dialogue.showModal();
    }
    function warn(text) {
      const area=dialogue.querySelector('.liuli-shelf-error');
      if(area) area.textContent=text;
    }
    function promptText(title,initial,commit,cap=48) {
      dialogStart(title);
      const form=el('form','liuli-shelf-edit');
      const input=el('input','liuli-library-input');
      input.maxLength=cap;
      input.autocomplete='off';
      input.setAttribute('aria-label',title);
      input.placeholder=title;
      input.value=initial;
      const save=el('button','liuli-shelf-btn liuli-shelf-primary','保存');
      save.type='submit';
      form.append(input,save);
      form.addEventListener('submit',attempt(async e=>{
        e.preventDefault();
        if(!input.value.trim())throw new Error('名称不能为空');
        save.disabled=true;
        try{await commit(input.value.trim());dialogue.close()}finally{save.disabled=false}
      }));
      dialogue.append(form);
      dialogShow();
      input.focus();input.select();
    }
    function confirmAction(title,text,action,commit) {
      dialogStart(title);
      dialogue.append(el('p','liuli-shelf-copy',text));
      const row=el('div','liuli-shelf-dialog-actions');
      const yes=button(action,'remove',async()=>{
        yes.disabled=true;
        try{await commit();dialogue.close()}finally{yes.disabled=false}
      },'danger');
      row.append(button('取消','',()=>dialogue.close()),yes);
      dialogue.append(row);
      dialogShow();
    }
    const selectedList=()=>lists.read().lists.find(item=>item.id===listId);
    const editable=()=>source==='sets'||source==='favorites';
    const editableId=()=>source==='favorites'?'favorites':listId;
    function rememberRefs(keys) {
      lists.rememberTitles(keys.filter(key=>key.startsWith('we:')&&lookup.has(key))
        .map(key=>[key,lookup.get(key).title]));
    }
    function addToList(keys) {
      if(!keys.length)return;
      dialogStart('加入播放列表');
      const options=el('div','liuli-shelf-list-options');
      for(const list of lists.read().lists) {
        const count=keys.filter(k=>!list.items.includes(k)).length;
        const b=button('','queue',()=>{
          rememberRefs(keys);lists.add(list.id,keys);dialogue.close();endBatch();
          tell('已加入「'+list.title+'」');
        });
        b.append(el('span','',list.title),el('small','',count?list.items.length+' 项':'已添加'));
        b.title=list.title;
        b.disabled=!count;
        options.append(b);
      }
      dialogue.append(options,button('新建播放列表','plus',()=>createList(keys),'plain'));
      dialogShow();
    }
    function createList(keys=[]) {
      promptText('新建播放列表','',async name=>{
        if(lists.read().lists.some(l=>l.title===name))throw new Error('已有同名列表');
        const id=lists.create(name);
        if(keys.length){rememberRefs(keys);lists.add(id,keys)}
        listId=id;
        await switchSource('sets');
        tell('已创建「'+name+'」');
      });
    }
    function manageList() {
      const active=selectedList();
      if(!active)return;
      dialogStart('管理播放列表');
      dialogue.append(el('p','liuli-shelf-copy',active.title+' · '+active.items.length+' 项'));
      const buttons=el('div','liuli-shelf-dialog-actions');
      buttons.append(button('重命名','edit',()=>promptText('重命名播放列表',active.title,name=>{
        if(lists.read().lists.some(l=>l.id!==active.id&&l.title===name))throw new Error('已有同名列表');
        lists.rename(active.id,name);
      })),button('复制','collection',()=>createList(active.items)),button('删除','remove',()=>confirmAction(
        '删除播放列表','删除「'+active.title+'」后，壁纸仍保留在原来的库中。','删除列表',()=>{
          lists.remove(active.id);listId='';return switchSource('sets');
        }),'danger'));
      dialogue.append(buttons);dialogShow();
    }
    const input=el('input','liuli-library-input');
    input.type='search';
    input.placeholder='搜索壁纸';
    input.setAttribute('aria-label','搜索壁纸');
    input.oninput=()=>{page=0;paint()};
    const search=el('div','liuli-shelf-search');
    search.innerHTML=ui.icon('detect',16);
    search.append(input);
    const typeFilter=select('筛选类型',[['all','全部类型'],...Object.entries(types).filter(([k])=>k!=='missing')],'all',()=>{page=0;paint()});
    const order=select('排序方式',[['normal','默认顺序'],['new','最近更新'],['name','按名称'],['size','文件大小']],'normal',()=>{page=0;paint()});
    const viewBtn=button('切换视图','list',()=>{
      view=view==='list'?'grid':'list';
      try {localStorage.setItem(layoutKey,view)}catch{}
      paint();
    },'plain',true);
    const batchBtn=button('多选','check',()=>{
      batch=!batch;selected.clear();paint();
    });
    const refreshBtn=button('刷新壁纸库','sync',()=>load(true),'plain',true);
    const importBtn=button('批量导入','import',()=>fileInput.click(),'primary');
    const folderBtn=button('导入文件夹','folder',()=>folderInput.click(),'plain',true);
    const saveCurrent=button('保存当前壁纸','plus',()=>collectCurrent(false),'plain');
    for(const [id,glyph] of [['local','folder'],['engine','engine'],['favorites','heart'],['sets','queue']]) {
      const b=button(titles[id],glyph,()=>switchSource(id),'tab');
      b.dataset.shelf=id;tabs.append(b);
    }
    section.append(tabs,commands);
    bar.append(search,typeFilter,order,viewBtn,batchBtn);
    function resetSearch(){
      input.value='';typeFilter.firstChild.value='all';
      order.firstChild.value='normal';page=0;
    }
    function renderSources(){
      for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.dataset.shelf===source));
      sub.replaceChildren();commands.replaceChildren();
      if(source==='local') {
        saveCurrent.hidden=!read().src||!entries.length;
        commands.append(saveCurrent,importBtn,folderBtn);
      }
      if(source==='favorites'&&entries.length)
        commands.append(button('建成列表','queue',()=>createList(entries.map(r=>r.key)),'plain'));
      if(source==='engine') {
        const values=[['library','所有已下载项目'],['playlist','当前屏幕的播放列表'],...playlists.map(x=>[x.id,x.title+' · '+x.count])];
        if(!values.some(x=>x[0]===origin))values.push([origin,'列表不可用']);
        sub.append(select('小红车列表',values,origin,v=>{origin=v;return switchSource('engine')}));
        if(origin==='playlist'&&screens>1)
          sub.append(select('浏览显示器',Array.from({length:screens},(_,i)=>[i,'显示器 '+(i+1)]),screen,v=>{screen=Number(v);return switchSource('engine')}));
        if(origin!=='library'){
          sub.append(button('用于定时随机','clock',()=>{
            const name=playlists.find(x=>x.id===origin)?.title||'';
            if(!engine.usePlaylist(screen,origin==='playlist'?'':origin,name))throw new Error('无法保存小红车列表');
            const we=parent.querySelector('.liuli-we');
            we.scrollIntoView({block:'center'});
            we.querySelector('.liuli-we-schedule input[type=checkbox]')?.focus({preventScroll:true});
            tell('已选中列表，可在 Wallpaper Engine 中开启定时随机');
          },'plain'));
        }
      }
      if(source==='sets') {
        const current=selectedList(), rows=lists.read().lists;
        if(current)sub.append(select('我的播放列表',rows.map(x=>[x.id,x.title+' · '+x.items.length]),current.id,v=>{
          listId=v;return switchSource('sets');
        }),button('管理播放列表','edit',manageList,'plain',true));
        commands.append(button('新建列表','plus',()=>createList(),'primary'));
      }
      if(source==='engine')sub.append(refreshBtn);
      else if(source==='favorites'&&!entries.length)refreshBtn.remove();
      else commands.append(refreshBtn);
      sub.hidden=!sub.childElementCount;
    }

    function endBatch() { selected.clear();batch=false;paint(); }
    function move(key,position) {
      if(!editable()||position<0||position>=entries.length)return;
      page=Math.floor(position/PAGE);
      lists.move(editableId(),key,position);
      requestAnimationFrame(()=>shelf.querySelector('[data-key="'+key+'"] .liuli-tile-open')?.focus({preventScroll:true}));
    }
    function remove(keys) {
      if(!keys.length)return;
      if(editable()) {
        lists.drop(editableId(),keys);endBatch();
        tell(source==='favorites'?'已取消收藏':'已从播放列表移除');return;
      }
      if(source!=='local')return;
      confirmAction('从本地库移除','将移除 '+keys.length+' 个已导入的副本和对应的列表条目，保留磁盘原文件及当前壁纸。','移除副本',async()=>{
        const removed=[];
        try {for(const key of keys){await db.remove(key.slice(6));removed.push(key)}}
        finally {
          if(removed.length) lists.forgetMany(removed);
          selected.clear();batch=false;
          await load();
        }
      });
    }
    function paintBatch(visible) {
      batchBar.replaceChildren();
      batchBar.hidden=!batch;
      if(!batch)return;
      const all=visible.length>0&&visible.every(r=>selected.has(r.key));
      batchBar.append(button(all?'取消本页':'全选本页','',()=>{
        for(const r of visible)all?selected.delete(r.key):selected.add(r.key);
        paint();
      },'plain'),el('span','liuli-shelf-count','已选 '+selected.size+' 项'));
      const keys=[...selected];
      if(keys.length) {
        batchBar.append(button('加入列表','plus',()=>addToList(keys)));
        if(source!=='favorites')batchBar.append(button('收藏','heart',()=>{
          rememberRefs(keys);lists.add('favorites',keys);endBatch();tell('已加入收藏');
        }));
        if(editable()||source==='local')batchBar.append(button('移除','remove',()=>remove(keys),'danger'));
      }
    }
    function image(row,wrapper) {
      const key=row.key;
      wrapper.classList.add('liuli-shelf-art');
      wrapper.innerHTML=ui.icon(row.type==='video'?'video':'wallpaper',26);
      const place=url=>{
        if(!url||!wrapper.isConnected||!/^data:image\/(?:webp|jpg|jpeg|png);base64,/.test(url))return;
        const picture=new Image();
        picture.alt='';picture.decoding='async';picture.draggable=false;
        picture.onload=()=>{if(wrapper.isConnected)wrapper.replaceChildren(picture)};
        picture.src=url;
      };
      if(row.thumb)queueMicrotask(()=>place(row.thumb));
      else if(row.hasPreview)catalog.thumbnail(key.slice(3)).then(place);
    }
    function toggleFavorite(row) {
      const was=lists.read().favorites.includes(row.key);
      if(!was)rememberRefs([row.key]);
      lists.favorite(row.key,!was);
      tell(was?'已取消收藏':'已收藏「'+row.title+'」');
    }
    function openPreview(row) {
      dialogStart('壁纸预览');
      const pic=el('div','liuli-shelf-preview');
      image(row,pic);
      const h=el('h3','liuli-shelf-name',row.title);
      const dynamic=['scene','web'].includes(row.kind) && window.LiuliWeLive;
      const playback=dynamic ? (dynamic.mode()==='preview'?'静态预览，可在动态渲染中开启播放':'由小红车播放，项目可能联网或发声') : '';
      const meta=[row.key.startsWith('we:')?'Wallpaper Engine':'本地副本',
        types[row.kind], row.type==='preview'?playback||'仅预览图':'',row.size?size(row.size):''].filter(Boolean);
      dialogue.append(pic,h,el('p','liuli-shelf-copy',meta.join(' · ')));
      const buttons=el('div','liuli-shelf-dialog-actions');
      const apply=button('设为壁纸','check',async()=>{
        apply.disabled=true;
        try{
          if(!await rotation.choose(row.key))throw new Error('无法应用该壁纸，请确认文件可用后重试');
          dialogue.close();
          controls.scrollIntoView({block:'nearest'});
          tell('已应用「'+row.title+'」');
        }finally{apply.disabled=false}
      },'primary');
      const star=button('收藏','heart',()=>{toggleFavorite(row);updateStar()});
      const updateStar=()=>{
        const saved=lists.read().favorites.includes(row.key);
        ui.button(star,'heart',saved?'已收藏':'收藏');
        star.setAttribute('aria-pressed',String(saved));
      };
      updateStar();
      if(!row.missing){
        buttons.append(apply,star,button('加入列表','plus',()=>addToList([row.key])),
          button('重命名','edit',()=>promptText('重命名壁纸',row.title,async title=>{
            if(row.key.startsWith('local:'))await db.rename(row.key.slice(6),title);
            lists.customize(row.key,{title});
            if(read().mediaKey===row.key)attach(row.key,title);
            await load();
          },80),'plain',true));
      }else dialogue.append(el('p','liuli-shelf-copy','项目已移除或尚未下载。刷新后重试，或将它从列表中移除。'));
      if(editable()||source==='local')buttons.append(button(editable()?'从列表移除':'移除副本','remove',()=>{
        dialogue.close(); remove([row.key]);
      },'danger',true));
      dialogue.append(buttons);
      dialogShow();
      if(!row.missing&&row.key.startsWith('local:')) {
        db.get(row.key.slice(6)).then(item=>{
          if(!dialogue.open||!pic.isConnected||!item)return;
          const video=item.type==='video';
          const node=el(video?'video':'img');
          previewUrl=URL.createObjectURL(item.file);
          if(video){
            node.muted=true;node.loop=true;node.playsInline=true;node.controls=true;
            node.preload='metadata';node.poster=item.thumb;
          }else node.alt=item.title;
          node.src=previewUrl;
          pic.replaceChildren(node);
        }).catch(()=>{if(dialogue.open&&pic.isConnected)warn('无法读取原文件，已显示缩略图')});
      }
    }
    function tile(row,idx,canSort,favorites) {
      const card=el('article','liuli-media-item');
      card.dataset.key=row.key;
      card.classList.toggle('is-current',row.key===currentKey);
      card.classList.toggle('is-selected',selected.has(row.key));
      if(row.missing)card.classList.add('is-missing');
      const open=button(row.title,'',()=>{
        if(batch) {
          if(selected.has(row.key))selected.delete(row.key);else selected.add(row.key);
          card.classList.toggle('is-selected',selected.has(row.key));
          open.setAttribute('aria-pressed',String(selected.has(row.key)));
          paintBatch(currentPage);return;
        }
        openPreview(row);
      },'plain');
      open.className='liuli-tile-open';
      open.setAttribute('aria-label',(batch?'选择 ':'预览 ')+row.title);
      if(batch)open.setAttribute('aria-pressed',String(selected.has(row.key)));
      open.title=row.title;
      const pic=el('span');
      image(row,pic);
      const title=el('span','liuli-tile-title',row.title);
      const previewOnly=row.type==='preview'&&!['scene','web'].includes(row.kind);
      const type=el('span','liuli-tile-type',types[row.kind]+(previewOnly?'预览':''));
      open.replaceChildren(pic,title,type);
      card.append(open);
      if(batch) {
        const check=el('span','liuli-tile-mark');
        check.innerHTML=ui.icon('check',14);
        card.append(check);
      }else if(!row.missing){
        const favorite=favorites.has(row.key);
        const star=button((favorite?'取消收藏 ':'收藏 ')+row.title,'heart',()=>toggleFavorite(row),'star',true);
        star.setAttribute('aria-pressed',String(favorite));
        card.append(star);
      }
      if(canSort&&!batch) {
        card.draggable=true;
        card.ondragstart=e=>{
          drag=row.key;
          e.dataTransfer.effectAllowed='move';
          e.dataTransfer.setData('text/plain',row.title);
          card.classList.add('is-dragging');
        };
        card.ondragover=e=>{if(drag&&drag!==row.key){e.preventDefault();card.classList.add('is-over')}};
        card.ondragleave=e=>{if(!card.contains(e.relatedTarget))card.classList.remove('is-over')};
        card.ondragend=()=>{drag=null;card.classList.remove('is-dragging')};
        card.ondrop=attempt(e=>{
          if(!drag)return;
          e.stopPropagation();e.preventDefault();
          const key=drag;drag=null;
          card.classList.remove('is-over');
          move(key,idx);
        });
        open.setAttribute('aria-description','按 Alt 加方向键调整顺序');
        open.addEventListener('keydown',attempt(e=>{
          if(!e.altKey||!/^Arrow(Down|Up|Left|Right)$/.test(e.key))return;
          e.preventDefault();e.stopPropagation();
          move(row.key,idx+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1));
        }));
        const actions=el('div','liuli-tile-move');
        const left=button('前移 '+row.title,'previous',()=>move(row.key,idx-1),'plain',true);
        const right=button('后移 '+row.title,'next',()=>move(row.key,idx+1),'plain',true);
        left.disabled=!idx;right.disabled=idx===entries.length-1;
        actions.append(left,right);card.append(actions);
      }
      return card;
    }
    let currentPage=[];
    function paint() {
      if(!host.open||loading)return;
      const state=lists.read(), faves=new Set(state.favorites);
      const lookupKey=input.value.trim().toLocaleLowerCase(), kind=typeFilter.firstChild.value;
      const sort=order.firstChild.value;
      const matches=entries.map(r=>({...r,title:state.custom[r.key]?.title||r.title}))
        .filter(r=>(kind==='all'||r.kind===kind)&&(!lookupKey||r.title.toLocaleLowerCase().includes(lookupKey)));
      if(sort==='name')matches.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN',{numeric:true}));
      if(sort==='new')matches.sort((a,b)=>(b.updated||b.added||0)-(a.updated||a.added||0));
      if(sort==='size')matches.sort((a,b)=>(b.size||0)-(a.size||0));
      const pages=Math.max(1,Math.ceil(matches.length/PAGE));
      page=Math.min(page,pages-1);
      currentPage=matches.slice(page*PAGE,(page+1)*PAGE);
      const sortable=editable()&&!lookupKey&&kind==='all'&&sort==='normal';
      shelf.dataset.view=view;
      shelf.replaceChildren(...currentPage.map((r,i)=>tile(r,i+page*PAGE,sortable,faves)));
      ui.button(viewBtn,view==='list'?'grid':'list',view==='list'?'网格视图':'列表视图',true);
      batchBtn.setAttribute('aria-pressed',String(batch));
      ui.button(batchBtn,batch?'close':'check',batch?'完成':'多选');
      batchBtn.disabled=!entries.length;
      paintBatch(currentPage);
      if(!matches.length) {
        const empty=el('div','liuli-shelf-empty');
        empty.innerHTML=ui.icon(entries.length?'detect':source==='engine'?'engine':source==='favorites'?'heart':'collection',25);
        const text=entries.length?'未找到匹配的壁纸':source==='local'?'拖入图片和视频，或收录当前壁纸':
          source==='favorites'?'点壁纸上的爱心，将它加入收藏':source==='engine'?'这里暂时没有可用项目':
          selectedList()?'列表还是空的，从本地或小红车中添加':'创建列表，自由混排本地和小红车壁纸';
        empty.append(el('span','',text));
        if(entries.length)empty.append(button('清空筛选','reset',()=>{resetSearch();paint()},'plain'));
        else if(source==='sets'&&!selectedList())empty.append(button('创建第一个列表','plus',()=>createList(),'plain'));
        else if(source==='local'&&read().src)empty.append(button('保存当前壁纸','plus',()=>collectCurrent(false),'plain'));
        else if(editable())empty.append(button('浏览本地壁纸','folder',()=>switchSource('local'),'plain'));
        shelf.append(empty);
      }
      const n=el('span','liuli-shelf-count',matches.length+' 项'+(sortable&&matches.length>1?' · 可拖动排序':''));
      pager.replaceChildren(n);
      if(pages>1){
        const flip=value=>{page=value;catalog.cancel();paint();bar.scrollIntoView({block:'nearest'})};
        const prev=button('上一页','previous',()=>flip(page-1),'plain',true);
        const next=button('下一页','next',()=>flip(page+1),'plain',true);
        const pick=select('壁纸库页码',Array.from({length:pages},(_,n)=>[n,(n+1)+' / '+pages]),page,v=>flip(Number(v)));
        prev.disabled=page===0;next.disabled=page>=pages-1;
        pager.append(prev,pick,next);
      }
      pager.hidden=!entries.length;
      bar.hidden=!entries.length;
    }

    function sourceRows(data=lists.read()) {
      if(!data.lists.some(r=>r.id===listId))listId=data.lists[0]?.id||'';
      return source==='favorites'?data.favorites:data.lists.find(r=>r.id===listId)?.items||[];
    }
    function updateEntries() {
      const data=lists.read(), keys=sourceRows(data);
      if(editable())entries=keys.map(key=>lookup.get(key)||{key,title:data.custom[key]?.title||'未找到的壁纸',missing:true,kind:'missing'});
      for(const k of selected)if(!entries.some(row=>row.key===k))selected.delete(k);
      renderSources();paint();syncRotation();
    }
    async function load(refresh=false) {
      if(!host.open)return;
      const ticket=++generation, here=source;
      loading=true;catalog.cancel();
      const needLocal=here==='local'||editable();
      const needEngine=here==='engine'||(editable()&&sourceRows().some(k=>k.startsWith('we:')));
      const mode=here==='engine'&&origin!=='library'?'playlist':'library';
      const playlistId=mode==='playlist'&&origin!=='playlist'?origin:'';
      renderSources();
      bar.hidden=batchBar.hidden=pager.hidden=true;
      shelf.setAttribute('aria-busy','true');
      shelf.replaceChildren(el('div','liuli-shelf-empty',needEngine?'正在读取小红车项目…':'正在打开壁纸库…'));
      tell('');
      try {
        const [a,b]=await Promise.allSettled([
          needLocal?db.list():[],needEngine?catalog.list({mode,monitor:screen,playlistId,refresh}):null
        ]);
        if(ticket!==generation)return;
        if(a.status==='rejected'||b.status==='rejected') {
          const err=a.reason||b.reason;
          if(err?.name!=='AbortError')tell(errorText(err),true);
        }
        local=(a.value||[]).map(item=>({...item,key:keyOf(item),kind:item.type}));
        const projects=(b.value?.items||[]).map(item=>({...item,key:'we:'+item.key}));
        if(b.value) {
          playlists=b.value.playlists;screens=Math.max(b.value.monitorCount,screen+1,1);
        }
        entries=here==='engine'?projects:local;
        lookup=new Map([...local,...projects].map(r=>[r.key,r]));
      } finally {
        if(ticket===generation) {
          loading=false;shelf.removeAttribute('aria-busy');updateEntries();
        }
      }
    }
    function switchSource(next) {
      source=next;batch=false;selected.clear();resetSearch();
      if(!host.open){host.open=true;return Promise.resolve()}
      return load();
    }
    function browse(options) {
      screen=options.monitor||0;origin=options.mode==='playlist'?options.playlistId||'playlist':'library';
      const result=switchSource('engine');
      queueMicrotask(()=>host.scrollIntoView({block:'start',behavior:'instant'}));
      return result;
    }
    function syncCurrent() {
      const st=read();
      currentKey=st.mediaKey||'';
      saveCurrent.hidden=!st.src||!entries.length;
      const fav=!!currentKey&&lists.read().favorites.includes(currentKey);
      star.hidden=!st.src;
      ui.button(star,'heart',fav?'取消收藏当前壁纸':'收藏当前壁纸',true);
      star.setAttribute('aria-pressed',String(fav));
      for(const card of shelf.children)card.classList.toggle('is-current',card.dataset.key===currentKey);
    }
    const star=button('收藏当前壁纸','heart',()=>collectCurrent(true),'save',true);
    star.addEventListener('click',e=>e.stopPropagation());
    controls.querySelector('.liuli-wall-picture').append(star);
    async function collectCurrent(favorite) {
      if(taking)return;
      const state=read();
      if(!state.src)throw new Error('请先选择壁纸');
      taking=true;star.disabled=true;
      try {
        let key=state.mediaKey;
        const needCopy=!favorite||!key||key.startsWith('local:')&&!await db.get(key.slice(6));
        if(needCopy) {
          const row=await db.captureCurrent(state);
          key=keyOf(row);
          if(!row.duplicate)lists.customize(key,{fit:state.fit||'cover',...Object.fromEntries(policy.filter(k=>k!=='title'&&state[k]!==undefined).map(k=>[k,state[k]]))});
          if(!state.mediaKey||state.mediaKey.startsWith('local:')) {
            if(state.src===read().src&&state.videoId===read().videoId)attach(key,state.name);
          }
        }
        if(favorite){
          const add=!lists.read().favorites.includes(key);
          if(add&&key.startsWith('we:')&&!lists.read().custom[key]?.title)
            lists.rememberTitles([[key,state.name||'Wallpaper Engine']]);
          lists.favorite(key,add);
          toast(add?'已加入收藏':'已取消收藏');
        }
        if(host.open&&(needCopy||editable()))await load();
        if(!favorite)tell('当前壁纸已保存到本地库');
        syncCurrent();
      }catch(err){toast(errorText(err));if(host.open)tell(errorText(err),true)}
      finally{taking=false;star.disabled=false}
    }
    async function importFiles(files) {
      if(!files.length||taking)return;
      if(files.length>500){toast('一次最多导入 500 项，请分批选择');return}
      taking=true;
      importBtn.disabled=true;
      const destination=source==='sets'&&host.open&&selectedList()?.id;
      const keys=[];
      let dup=0,failed=0,reason='';
      try{
        if(!destination)await switchSource('local');
        host.scrollIntoView({block:'nearest'});
        for(let i=0;i<files.length;i++){
          tell('正在导入 '+(i+1)+' / '+files.length);
          try{
            const row=await db.add(files[i]);
            if(row.duplicate)dup++;
            keys.push(keyOf(row));
          }catch(err){failed++;reason=errorText(err)}
        }
        if(destination&&keys.length)lists.add(destination,keys);
        await load();
        const summary=['已导入 '+(keys.length-dup)+' 项',dup?'已跳过 '+dup+' 项重复壁纸':'',
          destination&&keys.length?'已加入当前列表':'',failed?failed+' 项失败，'+reason:''].filter(Boolean).join(' · ');
        tell(summary,!!failed);
      }finally{taking=false;importBtn.disabled=false}
    }
    host.addEventListener('dragover',e=>{
      if(!e.dataTransfer?.types.includes('Files'))return;
      e.preventDefault();e.dataTransfer.dropEffect='copy';host.classList.add('is-dropping');
    });
    host.addEventListener('dragleave',e=>{if(!host.contains(e.relatedTarget))host.classList.remove('is-dropping')});
    host.addEventListener('drop',attempt(async e=>{
      if(!e.dataTransfer?.files?.length)return;
      e.preventDefault();e.stopPropagation();host.classList.remove('is-dropping');
      await importFiles([...e.dataTransfer.files]);
    }));
    const notice=el('span','liuli-rotation-notice');
    notice.setAttribute('role','status');
    const rotateMode=select('轮换方式',[['sequence','顺序循环'],['shuffle','随机不重复']],rotation.read().order,v=>rotation.set({order:v}));
    const rotateSource=select('轮换来源',[],'',v=>rotation.set({source:v}));
    const timer=el('div','liuli-wall-timing');
    timer.innerHTML=ui.intervalMarkup('自定义轮换间隔（分钟）')+ui.switchMarkup('定时轮换自定义列表');
    const refreshStep=ui.bindStepper(timer);
    const minutes=timer.querySelector('[type=number]'),auto=timer.querySelector('[type=checkbox]');
    const previous=button('上一张','previous',()=>rotation.step(-1),'soft',true);
    const next=button('下一张','next',()=>rotation.step(1),'soft',true);
    const playList=button('播放此列表','play',()=>{
      const id=source==='local'?'local':editableId();
      if(rotation.read().source!==id)return rotation.set({source:id});
      return rotation.step(1);
    },'plain');
    const rotateHead=el('div','liuli-rotation-head');
    rotateHead.append(el('strong','','自定义轮换'),notice,playList);
    const transport=el('div','liuli-rotation-transport');
    transport.append(previous,next);
    const selectors=el('div','liuli-rotation-selectors');
    selectors.append(rotateSource,rotateMode,transport);
    const timed=el('div','liuli-play-item');
    timed.innerHTML='<span>'+ui.icon('clock',16)+'定时更换</span>';
    timed.append(timer);
    rotationBar.append(rotateHead,selectors,timed);
    minutes.onchange=attempt(()=>{
      if(!Number.isInteger(minutes.valueAsNumber)||minutes.valueAsNumber<1||minutes.valueAsNumber>10080){
        minutes.value=String(rotation.read().minutes);refreshStep();throw new Error('请填写 1 到 10080 之间的整数分钟');
      }
      return rotation.set({minutes:minutes.valueAsNumber});
    });
    auto.onchange=attempt(()=>auto.checked?rotation.set({auto:true}):rotation.pause());
    function syncRotation(cfg=rotation.read()) {
      const data=lists.read();
      const choices=[['local','全部本地壁纸'],['favorites','我的收藏'],...data.lists.map(r=>[r.id,r.title])];
      const sourceSelect=rotateSource.firstChild;
      sourceSelect.replaceChildren(...choices.map(([id,title])=>new Option(title,id,false,id===cfg.source)));
      rotateMode.firstChild.value=cfg.order;
      if(document.activeElement!==minutes)minutes.value=cfg.minutes;
      auto.checked=cfg.auto;
      const pending=cfg.status==='busy';
      for(const ctl of [previous,next,playList,minutes,sourceSelect,rotateMode.firstChild])ctl.disabled=pending;
      refreshStep();
      const name=choices.find(r=>r[0]===cfg.source)?.[1]||'本地壁纸';
      const target=source==='local'?'local':editableId();
      playList.hidden=source==='engine'||!entries.length||target===cfg.source;
      const err=cfg.status==='error'||cfg.status==='empty';
      notice.dataset.tone=err?'error':'';
      notice.textContent=pending?'正在切换…':cfg.status==='empty'?'列表为空':err?'切换失败，原壁纸已保留':
        cfg.auto?'每 '+cfg.minutes+' 分钟':'手动切换';
      summary.querySelector('.liuli-shelf-desc').textContent=cfg.auto?name+' · '+notice.textContent:
        data.lists.length||data.favorites.length?data.lists.length+' 个列表 · '+data.favorites.length+' 项收藏':'本地导入、收藏与自定义轮换';
    }
    const unsub=lists.subscribe(()=>{
      if(!host.isConnected)return;
      syncCurrent();syncRotation();
      if(!host.open||loading||taking)return;
      const keys=sourceRows();
      if(editable()&&keys.some(k=>!lookup.has(k)))load();
      else updateEntries();
    });
    const off=rotation.subscribe(syncRotation);
    host.addEventListener('toggle',()=>{
      summary.querySelector('.liuli-shelf-link').textContent=host.open?'收起':'浏览';
      if(host.open){void load();return}
      generation++;loading=false;catalog.cancel();
      selected.clear();batch=false;entries=[];local=[];currentPage=[];lookup.clear();shelf.replaceChildren();
    });
    const cleanup=new MutationObserver(()=>{
      if(host.isConnected)return;
      cleanup.disconnect();releasePreview();unsub();off();catalog.dispose();generation++;clearTimeout(noticeTimer);
    });
    cleanup.observe(parent,{childList:true});
    syncRotation();syncCurrent();
    return { browse,importFiles,syncCurrent };
  }
  window.LiuliWallpaperLibrary = {mount};
})();
