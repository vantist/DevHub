(function(){
  var TT={en:{cp:'Copy',done:'Copied',lbl:'Copy command',lblq:'Copy this sentence',tabs:'Agent type'},ja:{cp:'コピー',done:'コピーしました',lbl:'コマンドをコピー',lblq:'この文をコピー',tabs:'エージェントの種類'},ko:{cp:'복사',done:'복사됨',lbl:'명령 복사',lblq:'이 문장 복사',tabs:'에이전트 종류'},zh:{cp:'複製',done:'已複製',lbl:'複製指令',lblq:'複製這句話',tabs:'agent 種類'}};
  var T=TT[document.documentElement.lang.slice(0,2).toLowerCase()]||TT.zh;
  // 語言切換連結帶上目前的錨點，讓切換後停在對應章節
  document.querySelectorAll('[data-lang-switch]').forEach(function(sw){var base=sw.getAttribute('href');var sync=function(){sw.setAttribute('href',base+location.hash)};sync();addEventListener('hashchange',sync)});
  document.documentElement.classList.add('js');
  // 語言選單：button 開關清單（aria-expanded），方向鍵／Home／End 在項目間移動，Esc 或點外面關閉並把焦點還給按鈕
  document.querySelectorAll('[data-langmenu]').forEach(function(m){
    var b=m.querySelector('.langbtn'),ul=m.querySelector('.langlist'),items=[].slice.call(ul.querySelectorAll('a'));
    function open(i){
      ul.hidden=false;b.setAttribute('aria-expanded','true');
      ul.style.left=ul.style.right='';
      var r=ul.getBoundingClientRect(); // 靠右對齊按鈕；按鈕在折行後的左側時，清單會超出視窗左緣，改靠左對齊
      if(r.left<8){ul.style.left='0';ul.style.right='auto'}
      if(i!=null)items[i].focus();
    }
    function close(back){ul.hidden=true;b.setAttribute('aria-expanded','false');if(back)b.focus()}
    var cur=Math.max(0,items.findIndex(function(a){return a.hasAttribute('aria-current')}));
    m.classList.add('on');close(false);
    b.onclick=function(){ul.hidden?open(null):close(false)};
    b.onkeydown=function(e){if(e.key==='Escape'&&!ul.hidden){e.preventDefault();close(true)}else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();open(cur)}};
    ul.onkeydown=function(e){
      var i=items.indexOf(document.activeElement),n=items.length,k=e.key;
      if(k==='Escape'){e.preventDefault();close(true);return}
      if(k==='ArrowDown')i=(i+1)%n;else if(k==='ArrowUp')i=(i+n-1)%n;else if(k==='Home')i=0;else if(k==='End')i=n-1;else return;
      e.preventDefault();items[i].focus();
    };
    document.addEventListener('click',function(e){if(!m.contains(e.target))close(false)});
    m.addEventListener('focusout',function(e){if(e.relatedTarget&&!m.contains(e.relatedTarget))close(false)});
  });
  var live=document.createElement('span');live.setAttribute('role','status');
  live.style.cssText='position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)';
  document.body.appendChild(live);
  // 複製 txt 並把按鈕文字暫時換成「已複製」；剪貼簿不可用時改為選取文字
  function copy(b,node,txt){
    var ok=function(){b.textContent=T.done;live.textContent=T.done;clearTimeout(b._t);b._t=setTimeout(function(){b.textContent=T.cp;live.textContent=''},1600)};
    var fail=function(){var r=document.createRange();r.selectNodeContents(node);var s=getSelection();s.removeAllRanges();s.addRange(r)};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(txt).then(ok,fail);else fail();
  }
  function btn(label){var b=document.createElement('button');b.type='button';b.className='cp';b.textContent=T.cp;b.setAttribute('aria-label',label);return b}
  document.querySelectorAll('.code').forEach(function(c){
    var pre=c.querySelector('pre');pre.tabIndex=0;
    var b=btn(T.lbl);
    b.onclick=function(){copy(b,pre,pre.textContent.replace(/\n$/,''))};
    c.appendChild(b);
  });
  // 範例句（入門指南頁）：.q 內的文字就是要貼給 agent 的整句話
  document.querySelectorAll('.say .q').forEach(function(q){
    // 先取純文字再 appendChild：之後 q 內會多出按鈕文字
    var node=q.firstElementChild||q,txt=node.textContent.trim(),b=btn(T.lblq);
    b.onclick=function(){copy(b,node,txt)};
    q.appendChild(b);
  });
  document.querySelectorAll('[data-tabs]').forEach(function(root,g){
  var panels=[].slice.call(root.querySelectorAll('.panel'));
  var list=document.createElement('div');list.className='tabs';list.setAttribute('role','tablist');list.setAttribute('aria-label',T.tabs);
  var tabs=panels.map(function(p,i){
    var b=document.createElement('button');b.type='button';b.setAttribute('role','tab');
    b.id='tab-'+g+'-'+i;b.textContent=p.dataset.tab;b.setAttribute('aria-controls','panel-'+g+'-'+i);
    p.id='panel-'+g+'-'+i;p.setAttribute('role','tabpanel');p.setAttribute('aria-labelledby',b.id);
    b.onclick=function(){sel(i,false)};
    list.appendChild(b);return b;
  });
  function sel(n,focus){
    tabs.forEach(function(b,i){var on=i===n;b.setAttribute('aria-selected',on);b.tabIndex=on?0:-1;panels[i].hidden=!on});
    if(focus)tabs[n].focus();
  }
  list.onkeydown=function(e){
    var i=tabs.indexOf(document.activeElement),n=tabs.length,k=e.key;
    if(i<0)return;
    if(k==='ArrowRight')i=(i+1)%n;else if(k==='ArrowLeft')i=(i+n-1)%n;else if(k==='Home')i=0;else if(k==='End')i=n-1;else return;
    e.preventDefault();sel(i,true);
  };
  root.insertBefore(list,root.firstChild);sel(0,false);
  });
})();
