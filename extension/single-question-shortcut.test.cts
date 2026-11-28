const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(`${__dirname}/content.js`,'utf8');
function harness(activeElementFactory){
    let listener;
    const calls={singles:0,notices:[]};
    const automation={running:false,paused:false,runId:0,processed:new Set(),completed:0,error:'',currentSignature:''};
    const Input=class{constructor(type){this.type=type;}};
    const TextArea=class{};const Select=class{};
    const activeElement=activeElementFactory ? activeElementFactory(Input) : null;
    const ctx=vm.createContext({automation,
        directRun:null,directRunStarting:false,
        SELECT_ONLY_NOTICE:'Answer selected. Shift+3 did not click Submit.',
        oneShotRunNotice:null,
        root:{style:{}},window:{},lifecycle:{signal:{}},performance,
        panelToken:'',isCollapsed:false,isMinimalMode:false,Element:class{},
        openPanel(){},closePanel(){},visionScan(){},render(){},
        document:{activeElement,querySelectorAll:()=>[],addEventListener:(_event,fn)=>{listener=fn;}},
        chrome:{runtime:{id:'test-extension',onMessage:{addListener(){}}}},
        location:{origin:'https://example.test',pathname:'/practice'},
        crypto:{randomUUID:()=>'run-1'},
        getAutomationContext:()=>({mode:'FULL',target:{id:'local-practice'},page:{type:'practice',authorized:true}}),
        getAutomationAdapter:()=>({id:'practice-fixture'}),
        getAuthorizedQuestion:()=>({type:'mcq',signature:'q1',text:'Q?',options:[{index:0,text:'A'},{index:1,text:'B'}]}),
        automationPolicy:{canExecute:action=>['select','validate','submit'].includes(action)},
        showAutomationNotice(message){calls.notices.push(message);},
        saveDirectRun(){},updateDirectRun(){},finishDirectRun(){},
        updateAutomationUI(){},
        startPracticeAutomation:options=>{calls.singles++;calls.startedWith=options;return Promise.resolve();},
        stopAutomation:state=>{automation.running=false;automation.state=state;},
        HTMLInputElement:Input,HTMLTextAreaElement:TextArea,HTMLSelectElement:Select});
    const start=source.indexOf('    function handleAutomationShortcut(');
    vm.runInContext(source.slice(start,source.indexOf('    // ── Vision scan',start)),ctx);
    const key=(overrides={})=>{
        const e={key:'$',code:'Digit4',altKey:false,shiftKey:true,ctrlKey:false,metaKey:false,
            composedPath:()=>[],preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;},...overrides};
        listener(e);return e;
    };
    return {ctx,automation,key,calls,resume:()=>{ctx.directRun=null;}};
}

test('Shift+4 starts one one-question run and swallows the key',()=>{
    const h=harness();const e=h.key();
    assert.equal(h.calls.singles,1);assert.equal(e.prevented,true);assert.equal(e.stopped,true);
    assert.equal(h.calls.startedWith.oneShot,true);
    assert.equal(h.calls.startedWith.selectOnly,undefined);
    assert.equal(h.ctx.directRun.type,'MCQ');assert.equal(h.ctx.directRun.total,1);
});

test('Shift+3 starts a select-only run: oneShot with selectOnly and total 1',()=>{
    const h=harness();const e=h.key({key:'#',code:'Digit3'});
    assert.equal(h.calls.singles,1);assert.equal(e.prevented,true);assert.equal(e.stopped,true);
    assert.equal(h.calls.startedWith.oneShot,true);
    assert.equal(h.calls.startedWith.selectOnly,true);
    assert.equal(h.ctx.directRun.type,'MCQ');assert.equal(h.ctx.directRun.total,1);
});

test('Shift+3 and Shift+4 trigger different runs and never each other',()=>{
    const h=harness();
    h.key({key:'#',code:'Digit3'});
    assert.equal(h.calls.startedWith.selectOnly,true);
    h.resume();
    h.key();
    assert.equal(h.calls.startedWith.selectOnly,undefined);
    assert.equal(h.calls.singles,2);
});

test('a second single-question key while a recorded run exists does nothing',()=>{
    const h=harness();
    h.key();
    const started=h.calls.singles;
    h.key({key:'#',code:'Digit3'});
    assert.equal(h.calls.singles,started,'the recorded run is still open');
});

test('a key that types the rupee glyph with Shift also triggers the run',()=>{
    const h=harness();h.key({key:'₹',code:'Digit4'});
    assert.equal(h.calls.singles,1);
});

test('Bare 4, repeat, composition, extra modifiers and prevented events do nothing',()=>{
    const h=harness();
    for(const overrides of [{shiftKey:false},{repeat:true},{isComposing:true},{defaultPrevented:true},
        {ctrlKey:true},{metaKey:true},{altKey:true},{code:'Digit5',key:'%'},{code:'KeyA',key:'a'}]){
        assert.equal(h.key(overrides).prevented,undefined);
    }
    assert.equal(h.calls.singles,0);
    assert.deepEqual(h.calls.notices,[]);
});

test('The shortcut is ignored while a text field or editor has focus',()=>{
    const h=harness(Input=>new Input('text'));
    assert.equal(h.key().prevented,undefined);
    assert.equal(h.calls.singles,0);
    const h2=harness(()=>({isContentEditable:true}));
    assert.equal(h2.key().prevented,undefined);
    assert.equal(h2.calls.singles,0);
});

test('Radio or checkbox focus still allows Shift+4',()=>{
    const h=harness(Input=>new Input('radio'));
    h.key();
    assert.equal(h.calls.singles,1);
});

test('An active automation run is reported and never restarted',()=>{
    const h=harness();h.ctx.automation.running=true;
    h.key();
    assert.equal(h.calls.singles,0);
    assert.deepEqual(h.calls.notices,['Automation is already running. Pause or stop it before solving a single question.']);
});

test('Pages without a readable question only show a notice',()=>{
    const h=harness();h.ctx.getAuthorizedQuestion=()=>null;
    h.key();
    assert.equal(h.calls.singles,0);
    assert.deepEqual(h.calls.notices,['No question is visible on this screen.']);
});

test('Coding and journal pages defer to Alt+A',()=>{
    const h=harness();
    h.ctx.window.BrowserAssistantJournal={matches:()=>true};
    h.key();
    assert.equal(h.calls.singles,0);
    h.ctx.window.BrowserAssistantJournal=undefined;
    h.ctx.window.BrowserAssistantCoding={getQuestion:()=>({type:'code'})};
    h.key();
    assert.equal(h.calls.singles,0);
    assert.equal(h.calls.notices.length,2);
});

test('Unauthorized targets never start a run',()=>{
    const h=harness();h.ctx.automationPolicy.canExecute=()=>false;
    h.key();
    assert.equal(h.calls.singles,0);
    assert.deepEqual(h.calls.notices,['This page is not available for automation.']);
});

test('A starter failure surfaces as an ERROR state instead of an unhandled rejection',async()=>{
    const h=harness();h.ctx.startPracticeAutomation=async()=>{throw Error('Cannot start');};
    h.key();
    await Promise.resolve();await Promise.resolve();
    assert.equal(h.automation.state,'ERROR');
    assert.equal(h.automation.error,'Cannot start');
});
