(function(){
  var en=/^en/i.test(document.documentElement.lang);
  var T=en?{cp:'Copy',done:'Copied',lbl:'Copy command',tabs:'Agent type'}:{cp:'複製',done:'已複製',lbl:'複製指令',tabs:'agent 種類'};
  // 語言切換連結帶上目前的錨點，讓切換後停在對應章節
  var sw=document.querySelector('[data-lang-switch]');
  if(sw){var base=sw.getAttribute('href');var sync=function(){sw.setAttribute('href',base+location.hash)};sync();addEventListener('hashchange',sync)}
  document.documentElement.classList.add('js');
  var live=document.createElement('span');live.setAttribute('role','status');
  live.style.cssText='position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)';
  document.body.appendChild(live);
  document.querySelectorAll('.code').forEach(function(c){
    var pre=c.querySelector('pre');pre.tabIndex=0;
    var b=document.createElement('button');b.type='button';b.className='cp';b.textContent=T.cp;
    b.setAttribute('aria-label',T.lbl);
    var t;
    b.onclick=function(){
      var txt=pre.textContent.replace(/\n$/,'');
      var ok=function(){b.textContent=T.done;live.textContent=T.done;clearTimeout(t);t=setTimeout(function(){b.textContent=T.cp;live.textContent=''},1600)};
      var fail=function(){var r=document.createRange();r.selectNodeContents(pre);var s=getSelection();s.removeAllRanges();s.addRange(r)};
      if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(txt).then(ok,fail);else fail();
    };
    c.appendChild(b);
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
