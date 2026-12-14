import { motorCopy } from '../lib/sii-motor-copy';
import { motorConnectors, motorInstallCommand, motorSetupPrompt, motorBenchmarkFeed, motorModelId, selectMotorEngine, standaloneMotorEngine } from '../lib/sii-motor-contract';
import { launchTargets, dispatchSkillLaunch } from '../lib/skill-launch';

const motorWindow=document.querySelector<HTMLDialogElement>('[data-motor-window]');
const motorLauncher=document.querySelector<HTMLDialogElement>('[data-motor-launcher]');
if(motorWindow && motorLauncher)initializeMotor(motorWindow,motorLauncher);
function initializeMotor(dialog:HTMLDialogElement,launcher:HTMLDialogElement) {
  const t=motorCopy(document.documentElement.lang);
  const q=<T=HTMLElement>(selector:string)=>dialog.querySelector(selector) as T;
  const lq=<T=HTMLElement>(selector:string)=>launcher.querySelector(selector) as T;
  const modelPicker=q<HTMLSelectElement>('[data-motor-model]');
  let harness='claude-code', selected='', converting=false, returnFocus:HTMLElement|null=null;
  type Model={id:string;title:string;url:string;packageSizeBytes:number};
  type Package={licenseUrl?:string;packageUrl:string;packageSha256:string;packageSignatureBase64:string;minMotorVersion:string;family:string;recommendedPlatforms:string[]};
  type Artifact={version:string;platform:string;supportedModelFamilies:string[];downloadUrl:string;sha256:string;signatureBase64:string};
  type Manifest={catalog:Model[];modelAutoSelect:Record<string,Package>;artifacts:Artifact[]};
  let manifest:Manifest|null=null;
  const status=(message:string)=>{q('[data-motor-status]').textContent=message;};
  const safePath=(value:unknown,prefix:string):value is string=>typeof value==='string'&&value.startsWith(prefix)&&!value.includes('\\')&&!value.includes('..')&&!/[\r\n]/.test(value);
  const copy=async(value:string)=>{try{await navigator.clipboard.writeText(value);return true;}catch{return false;}};
  const currentPrompt=()=>selected?motorSetupPrompt(selected,harness):'';
  const currentCommand=()=>selected?motorInstallCommand(selected,harness,q<HTMLInputElement>('[data-motor-dry]').checked):'';
  function tab(name:string) {
    dialog.querySelectorAll<HTMLButtonElement>('[data-motor-tab]').forEach(button=>{const active=button.dataset.motorTab===name;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;});
    dialog.querySelectorAll<HTMLElement>('[data-motor-panel]').forEach(panel=>{panel.hidden=panel.dataset.motorPanel!==name;});
  }
  function mode(convert:boolean) {
    converting=convert;q('[data-motor-setup]').hidden=convert;q('[data-motor-conversion]').hidden=!convert;
    q('[data-motor-convert]').textContent=convert?t.hub:t.convert;
    renderSetup();
    if(convert)void account();
  }
  function renderSetup() {
    const profile=motorConnectors.find(item=>item.id===harness)!;
    const model=manifest?.modelAutoSelect[selected];
    const engine=manifest&&model?selectMotorEngine(manifest.artifacts,model):undefined;
    const download=manifest ? standaloneMotorEngine(engine?[engine]:manifest.artifacts) : undefined;
    const available=Boolean(model&&engine&&download===engine&&safePath(model.packageUrl,'/motor/download/'));
    q<HTMLButtonElement>('[data-motor-copy]').disabled=converting||!available;
    q<HTMLButtonElement>('[data-motor-play]').disabled=converting||!available;
    const message=download?t.engineOnly:t.unavailable;
    q('[data-motor-command]').textContent=available?currentCommand():message;
    q('[data-motor-preview-option]').hidden=!available;
    q('[data-motor-prompt-details]').hidden=!available;
    q('[data-motor-mode]').hidden=!available;
    q('[data-motor-manual-hint]').textContent=available?t.manualHint:message;
    q('[data-motor-copy-config]').hidden=!available;
    q('[data-motor-prompt]').textContent=available?currentPrompt():'';
    q('[data-motor-mode]').textContent=(profile.setupMode==='wrapper'?t.wrapper:t.manualHint)+(profile.verification==='configuration-only'?` ${t.configOnly}`:'');
    const config='configSnippet' in profile?profile.configSnippet:'envSnippet' in profile?profile.envSnippet:'setupCommand' in profile?profile.setupCommand:'configYaml' in profile?profile.configYaml:'configJson' in profile?JSON.stringify(profile.configJson,null,2):JSON.stringify({baseUrl:'http://127.0.0.1:8088/v1',model:selected||motorModelId},null,2);
    q('[data-motor-config]').textContent=available?(config??'').replaceAll(motorModelId,selected):'';
    q('[data-motor-config]').closest('pre')!.hidden=!available;
    q('[data-motor-downloads]').hidden=!download;
    const engineLink=q<HTMLAnchorElement>('[data-motor-engine]'), packageLink=q<HTMLAnchorElement>('[data-motor-package]');
    for(const link of [engineLink,packageLink]){link.removeAttribute('href');link.removeAttribute('title');}
    packageLink.hidden=!available;
    q('[data-motor-terms]').hidden=!available||model?.licenseUrl!=='/motor/lfm3-1.7b-terms.txt';
    if(download){engineLink.href='/receive?item='+download.downloadUrl.slice('/motor/download/'.length);engineLink.title=`SHA-256 ${download.sha256}`;}
    if(available&&model){packageLink.href='/receive?item='+model.packageUrl.slice('/motor/download/'.length);packageLink.title=`SHA-256 ${model.packageSha256}`;}
    dialog.querySelectorAll('[data-motor-harness]').forEach(button=>button.setAttribute('aria-pressed',String((button as HTMLElement).dataset.motorHarness===harness)));
  }
  let loading:Promise<void>|null=null;
  async function releases(preferred?:string) {
    if(loading){await loading;if(preferred&&manifest?.modelAutoSelect[preferred]){selected=preferred;modelPicker.value=selected;renderSetup();}return;}
    loading=(async()=>{
      manifest=null;selected='';renderSetup();status(t.loading);
      modelPicker.disabled=true;modelPicker.replaceChildren(new Option(t.loading,''));
      q('[data-motor-command]').textContent=t.loading;
      try {
        const response=await fetch('/motor/manifest.json',{headers:{accept:'application/json'}});
        if(!response.ok)throw new Error('unavailable');
        const data=await response.json() as Manifest;
        if(!Array.isArray(data.catalog)||!data.modelAutoSelect||!Array.isArray(data.artifacts))throw new Error('invalid');
        manifest=data;modelPicker.replaceChildren();
        for(const model of data.catalog)if(/^[a-z0-9][a-z0-9.-]{0,95}$/.test(model.id)&&data.modelAutoSelect[model.id])modelPicker.add(new Option(`${model.title} · ${(model.packageSizeBytes/1024**3).toFixed(2)} GiB`,model.id));
        if(!modelPicker.options.length)modelPicker.add(new Option(t.noModels,''));
        modelPicker.disabled=!modelPicker.options[0]?.value;
        selected=preferred&&Array.from(modelPicker.options).some(option=>option.value===preferred)?preferred:modelPicker.options[0]?.value??'';modelPicker.value=selected;
        status(selected?'':t.noModels);
      }catch{manifest=null;selected='';modelPicker.replaceChildren(new Option(t.noModels,''));status(t.unavailable);}
      renderSetup();
    })();
    await loading;loading=null;
  }
  function open(trigger?:HTMLElement) {
    returnFocus=trigger??document.activeElement as HTMLElement;
    if(!dialog.open)dialog.showModal();
    mode(trigger?.dataset.motorOpen==='convert'||(!trigger&&location.pathname.includes('/account')));
    const ref=trigger?.dataset.motorSource;
    if(ref){q<HTMLSelectElement>('[name=sourceType]').value='superii_repo';sourceMode();q<HTMLSelectElement>('[name=ownedRef]').dataset.preferred=ref;}
    void releases(trigger?.dataset.motorModel||new URL(location.href).searchParams.get('motor')||undefined);
  }
  document.querySelectorAll<HTMLElement>('[data-motor-open]').forEach(button=>button.addEventListener('click',()=>open(button)));
  dialog.addEventListener('close',()=>returnFocus?.focus());
  q('[data-motor-close]').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
  q('[data-motor-convert]').addEventListener('click',()=>mode(!converting));
  modelPicker.addEventListener('change',()=>{selected=modelPicker.value;mode(false);});
  dialog.querySelectorAll<HTMLElement>('[data-motor-harness]').forEach(button=>button.addEventListener('click',()=>{harness=button.dataset.motorHarness!;renderSetup();}));
  q('[data-motor-dry]').addEventListener('change',renderSetup);
  dialog.querySelectorAll<HTMLElement>('[data-motor-tab]').forEach(button=>button.addEventListener('click',()=>tab(button.dataset.motorTab!)));
  function keyboardTabs(root:HTMLElement,attribute:string) {
    root.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;const current=event.target as HTMLButtonElement;if(!current.matches(attribute))return;const buttons=[...root.querySelectorAll<HTMLButtonElement>(attribute)];const index=buttons.indexOf(current);const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;event.preventDefault();buttons[next].click();buttons[next].focus();});
  }
  keyboardTabs(dialog,'[data-motor-tab]');keyboardTabs(launcher,'[data-motor-launch-tab]');
  q('[data-motor-copy]').addEventListener('click',async()=>status(await copy(currentCommand())?t.copied:t.copyFailed));
  q('[data-motor-copy-config]').addEventListener('click',async()=>status(await copy(q('[data-motor-config]').textContent??'')?t.copied:t.copyFailed));
  q('[data-motor-share]').addEventListener('click',async()=>{const url=new URL('/models',location.origin);if(selected)url.searchParams.set('motor',selected);url.hash='sii-motor';try{if(navigator.share)await navigator.share({title:'Sii Motor ⚙️',url:url.href});else status(await copy(url.href)?t.copied:t.copyFailed);}catch{/* A cancelled share is not a failure. */}});
  function launchGroup(group:'code'|'chat') {
    const list=lq('[data-motor-launch-targets]');list.replaceChildren();
    launcher.querySelectorAll<HTMLElement>('[data-motor-launch-tab]').forEach(button=>{const active=button.dataset.motorLaunchTab===group;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;});
    const add=(name:string,action:()=>void)=>{const button=document.createElement('button');button.type='button';button.textContent=name;button.addEventListener('click',action);list.appendChild(button);};
    const showPrompt=()=>{const field=lq<HTMLTextAreaElement>('[data-motor-launch-prompt]');field.value=currentPrompt();field.closest('details')!.open=true;lq('[data-motor-launch-status]').textContent=t.pasted;};
    if(group==='code')for(const profile of motorConnectors.filter(h=>h.tier==='hero'))add(profile.name,async()=>{harness=profile.id;renderSetup();showPrompt();lq('[data-motor-launch-status]').textContent=await copy(currentPrompt())?t.paste:t.pasted;});
    for(const target of launchTargets.filter(item=>item.group===group))add(target.name,async()=>{
      showPrompt();
      const result=await dispatchSkillLaunch(target,currentPrompt(),{copy,open:url=>Boolean(window.open(url,'_blank','noopener,noreferrer')),openNative:url=>{location.href=url;}},/Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
      lq('[data-motor-launch-status]').textContent=result.copied?t.paste:t.pasted;
    });
  }
  q('[data-motor-play]').addEventListener('click',()=>{launchGroup('code');lq<HTMLTextAreaElement>('[data-motor-launch-prompt]').value=currentPrompt();lq('[data-motor-launch-status]').textContent='';launcher.showModal();});
  lq('[data-motor-launch-close]').addEventListener('click',()=>launcher.close());
  launcher.querySelectorAll<HTMLElement>('[data-motor-launch-tab]').forEach(button=>button.addEventListener('click',()=>launchGroup(button.dataset.motorLaunchTab as 'code'|'chat')));
  const measured=motorBenchmarkFeed.realHarnessBenchmarks.osaurusAppNativeMlxHeadToHead.officialOsaurusBench3Runs.prompt512;
  for(const [name,value] of [['Osaurus MLX',measured.osaurusNativeMlxDecodeTokS],['Sii Motor ⚙️',measured.siiMotorDecodeTokS]] as const){const row=document.createElement('div');row.className='motor-bar';const label=document.createElement('span');label.textContent=name;const meter=document.createElement('meter');meter.min=0;meter.max=200;meter.value=value;meter.setAttribute('aria-label',`${name}: ${value} ${t.throughput}`);const figure=document.createElement('strong');figure.textContent=value.toFixed(2);row.appendChild(label);row.appendChild(meter);row.appendChild(figure);q('[data-motor-benchmarks]').appendChild(row);}
  const unit=document.createElement('p');unit.className='motor-note';unit.textContent=t.throughput;q('[data-motor-benchmarks]').appendChild(unit);
  type Owned={owner_handle:string;slug:string;title:string;owner_organization_id:string|null;visibility:string};
  let owned:Owned[]=[],requestKey='',lastPayload='';
  function sourceMode(){const local=q<HTMLSelectElement>('[name=sourceType]').value==='superii_repo';q('[data-motor-hf]').hidden=local;q('[data-motor-owned]').hidden=!local;q<HTMLInputElement>('[name=sourceRef]').disabled=local;q<HTMLSelectElement>('[name=ownedRef]').disabled=!local;}
  q('[name=sourceType]').addEventListener('change',sourceMode);
  q('[name=ownedRef]').addEventListener('change',()=>{const ref=q<HTMLSelectElement>('[name=ownedRef]').value;const repo=owned.find(r=>`${r.owner_handle}/${r.slug}`===ref);if(repo?.visibility==='private')q<HTMLSelectElement>('[name=visibility]').value='private';});
  const errorText=(code?:string)=>({authentication_required:t.signIn,converter_unavailable:t.converterOff,storage_limit:t.quota,private_plan_required:t.privatePlan,private_source:t.privateSource,source_unavailable:t.sourceUnavailable,size_unknown:t.sizeUnknown}[code??'']??t.failed);
  let accountLoading=false;
  async function account() {
    if(accountLoading)return;accountLoading=true;q('[data-motor-account-status]').textContent=t.loading;
    try{
      const response=await fetch('/api/motor/conversions',{headers:{accept:'application/json'},cache:'no-store'});
      if(response.status===401){q('[data-motor-account]').hidden=true;q('[data-motor-signin]').hidden=false;q('[data-motor-account-status]').textContent=t.signIn;return;}
      if(!response.ok)throw new Error('unavailable');
      const data=await response.json() as {converterAvailable:boolean;storage:{plan:string;usedBytes:number;reservedBytes:number;limitBytes:number};repositories:Owned[];jobs:Array<{status:string;sourceRef:string;url:string|null}>};
      q('[data-motor-signin]').hidden=true;q('[data-motor-account]').hidden=false;q('[data-motor-account-status]').textContent=data.converterAvailable?'':t.converterOff;
      const {usedBytes,reservedBytes,limitBytes}=data.storage;q('[data-motor-storage]').textContent=`${t.storage}: ${(usedBytes/1024**3).toFixed(2)} / ${(limitBytes/1024**3).toFixed(0)} GiB · ${t.reserved}: ${(reservedBytes/1024**3).toFixed(2)} GiB`;
      const meter=q<HTMLMeterElement>('[data-motor-meter]');meter.max=limitBytes;meter.value=usedBytes+reservedBytes;
      owned=data.repositories;const select=q<HTMLSelectElement>('[name=ownedRef]'),prior=select.dataset.preferred||select.value;select.replaceChildren();for(const repo of owned)select.add(new Option(repo.title||repo.slug,`${repo.owner_handle}/${repo.slug}`));if([...select.options].some(o=>o.value===prior))select.value=prior;delete select.dataset.preferred;select.dispatchEvent(new Event('change'));
      const list=q('[data-motor-jobs]');list.replaceChildren();for(const job of data.jobs){const row=document.createElement('li');const label=document.createElement('span');label.textContent=job.sourceRef;const state=document.createElement('span');state.textContent=job.status==='failed'?t.failedJob:t[job.status as keyof typeof t]??t.failedJob;row.appendChild(label);row.appendChild(state);if(safePath(job.url,'/models/')){const link=document.createElement('a');link.href=job.url;link.textContent=t.open;row.appendChild(link);}list.appendChild(row);}if(!data.jobs.length){const row=document.createElement('li');row.textContent=t.emptyJobs;list.appendChild(row);}
    }catch{q('[data-motor-account-status]').textContent=t.failed;}finally{accountLoading=false;}
  }
  q('[data-motor-refresh]').addEventListener('click',()=>void account());
  q<HTMLFormElement>('[data-motor-form]').addEventListener('submit',async(event)=>{
    event.preventDefault();const form=event.currentTarget as HTMLFormElement,button=form.querySelector<HTMLButtonElement>('[type=submit]')!;button.disabled=true;q('[data-motor-ready]').hidden=true;
    const sourceType=q<HTMLSelectElement>('[name=sourceType]').value,sourceRef=(sourceType==='superii_repo'?q<HTMLSelectElement>('[name=ownedRef]').value:q<HTMLInputElement>('[name=sourceRef]').value.trim()),visibility=q<HTMLSelectElement>('[name=visibility]').value;
    const payload=JSON.stringify({sourceType,sourceRef,visibility});if(payload!==lastPayload){requestKey=crypto.randomUUID();lastPayload=payload;}
    q('[data-motor-submit-status]').textContent=t.dispatching;
    try{const response=await fetch('/api/motor/conversions',{method:'POST',headers:{'content-type':'application/json','idempotency-key':requestKey},body:payload});const data=await response.json() as {status?:string;code?:string;url?:string};if(!response.ok){q('[data-motor-submit-status]').textContent=errorText(data.code);if(response.status!==503||data.code==='converter_unavailable'){lastPayload='';}return;}q('[data-motor-submit-status]').textContent=data.status==='ready'?t.ready:data.status==='queued'?t.queued:t.dispatching;if(safePath(data.url,'/models/')){q<HTMLAnchorElement>('[data-motor-ready]').href=data.url;q('[data-motor-ready]').hidden=false;}void account();}catch{q('[data-motor-submit-status]').textContent=t.failed;}finally{button.disabled=false;}
  });
  if(location.hash==='#sii-motor')open();
}
