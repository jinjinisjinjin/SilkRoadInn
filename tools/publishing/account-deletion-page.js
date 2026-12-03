(function () {
  'use strict';
  const form=document.querySelector('#deleteForm'),result=document.querySelector('#result'),button=form.querySelector('[type="submit"]'),reset=document.querySelector('#resetButton');
  let auth,lifecycle,ready=false;
  const errors={AUTH_REQUIRED:'请检查邮箱和密码',AUTH_IDENTITY_CHANGED:'请使用原账号继续删除',NETWORK_UNAVAILABLE:'暂时无法联网，请稍后重试',REQUEST_TIMEOUT:'连接超时，请稍后重试',LOGIN_RATE_LIMITED:'尝试较多，请稍后再试',RECENT_LOGIN_REQUIRED:'请重新输入密码',CLOUD_ACCESS_DENIED:'暂时无法删除，请联系开发者',DELETION_STATE_UNREADABLE:'删除记录无法读取，请联系开发者'};
  function render(){
    const pending=lifecycle?.pending(),local=pending?.stage==='local',email=auth?.profile?.()?.email;
    document.querySelector('#passwordLabel').hidden=local;reset.hidden=local;form.elements.password.required=!local;button.textContent=pending?'继续删除':'确认删除';
    if(pending&&email){form.elements.email.value=email;form.elements.email.readOnly=true;}
  }
  try {
    const namespace='firebase-'+window.SilkRoadPublicProject.projectId+'-public';
    const key='silkroad_delete_web_session_v1';
    auth=window.SilkRoadFirebase.createAuth({config:window.SilkRoadPublicProject,sessionStore:{get:async()=>sessionStorage.getItem(key),put:async v=>sessionStorage.setItem(key,v),remove:async()=>sessionStorage.removeItem(key)}});
    lifecycle=window.SilkRoadAccountDeletion.createLifecycle({namespace,storage:sessionStorage,auth,
      transportFor:accountId=>window.SilkRoadFirebase.createTransport({config:window.SilkRoadPublicProject,publicAccounts:true,accountId,getAccessToken:()=>auth.getAccessToken(accountId),inspectSnapshot:()=>null}),completeLocal:async()=>({})});
    render();
    ready=true;
    void auth.restore().then(render).catch(()=>{result.textContent='登录信息无法读取，请联系开发者';button.disabled=true;reset.disabled=true;});
  } catch { result.textContent='页面暂不可用，请联系开发者';button.disabled=true;reset.disabled=true; }
  reset.addEventListener('click',async()=>{
    if(reset.disabled||!form.elements.email.reportValidity())return;reset.disabled=true;button.disabled=true;result.textContent='正在发送…';
    try{await auth.sendPasswordReset(form.elements.email.value);result.textContent='若邮箱已注册，将收到重置邮件';}
    catch(cause){result.textContent=errors[cause?.code]||'邮件未发送，请稍后重试';}
    finally{reset.disabled=false;button.disabled=false;}
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(button.disabled)return;button.disabled=true;reset.disabled=true;result.textContent='正在删除…';
    const username=form.elements.email.value,password=form.elements.password.value;form.elements.password.value='';
    try {
      await auth.restore();let pending=lifecycle.pending(),accountId=pending?.accountId;
      if(pending&&auth.profile()?.email&&auth.profile().email.toLowerCase()!==username.trim().toLowerCase())throw Object.assign(new Error(),{code:'AUTH_IDENTITY_CHANGED'});
      if(!accountId){accountId=await auth.signIn({username,password});await auth.verifyIdentity(accountId);}
      await lifecycle.run({accountId,username,password});form.hidden=true;result.textContent='账号及云端游戏数据已删除';
    }catch(cause){result.textContent=errors[cause?.code]||'删除尚未完成，请重试或联系开发者';}
    finally{button.disabled=false;reset.disabled=false;render();}
  });
  if(ready){button.disabled=false;reset.disabled=false;}
})();
