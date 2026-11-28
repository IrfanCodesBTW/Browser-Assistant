const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(`${__dirname}/content.js`,'utf8');

function harness(){
    const calls={submits:0,submitButtons:0,waits:0,selected:0};
    const automation={running:false,paused:false,runId:0,processed:new Set(),completed:0,
        error:'',currentSignature:'',oneShot:false,selectOnly:false};
    const question={type:'mcq',signature:'q1',text:'Q?',selectionType:'single',
        options:[{index:0,text:'A'},{index:1,text:'B'}]};
    const ctx=vm.createContext({automation,document:{},Date,
        window:{location:{origin:'https://example.test',href:'https://example.test/practice',pathname:'/practice'},
            BrowserAssistantQuestionVisuals:{nodes:()=>[]}},
        location:{origin:'https://example.test',href:'https://example.test/practice',pathname:'/practice'},
        getAutomationContext:()=>({mode:'FULL',target:{id:'local-practice'}}),
        getAutomationAdapter:()=>({id:'practice-fixture',getBlockingReason:()=>null,isSaving:()=>false,
            isComplete:()=>false,getSubmittedAdvance:()=>null,getFinalQuizSubmit:()=>null,
            isWaitingForParticipants:()=>false}),
        getAuthorizedQuestion:()=>question,
        hasSameQuestionOptions:()=>true,
        answerIndexesFromResult:()=>[0],
        waitWhilePaused:async()=>true,
        waitForOptionSelection:async(q,index)=>{calls.selected++;
            return {...q,signature:'q1',
                options:q.options.map((option,position)=>({...option,
                    isSelected:()=>position===index,input:{checked:position===index}}))};},
        waitForQuestionSubmit:async()=>{calls.waits++;return {button:{click(){calls.submitButtons++;}}};},
        submitPracticeAnswer:async(q,button)=>{calls.submits++;button?.click?.();return false;},
        stopAfterSelectOnly(){automation.state='ANSWER_READY';automation.running=false;automation.state='COMPLETED';},
        automationPolicy:{canExecute:()=>true},
        checkServer:async()=>{},
        requestPracticeAnswer:async()=>({data:{answer_verified:true,
            results:JSON.stringify([{type:'mcq',answer:'Option A'}])}}),
        updateAutomationUI(){},
        stopAutomation:state=>{automation.running=false;automation.state=state;}});
    const start=source.indexOf('    async function startPracticeAutomation(');
    vm.runInContext(source.slice(start,source.indexOf('    async function requestPracticeAnswer(',start)),ctx);
    const run=async options=>{await ctx.startPracticeAutomation(options);};
    return {automation,calls,run};
}

test('Shift+3 selects the verified answer and stops before Submit is awaited or clicked',async()=>{
    const h=harness();
    await h.run({oneShot:true,selectOnly:true});
    assert.equal(h.automation.state,'COMPLETED');
    assert.equal(h.automation.oneShot,true);
    assert.equal(h.automation.selectOnly,true);
    assert.equal(h.calls.selected,1,'the verified option is ticked and confirmed');
    assert.equal(h.calls.waits,0,'no Submit button is ever awaited');
    assert.equal(h.calls.submitButtons,0);
    assert.equal(h.calls.submits,0,'Submit is never clicked');
});

test('Shift+4 still solves and submits the same question',async()=>{
    const h=harness();
    await h.run({oneShot:true});
    assert.equal(h.automation.oneShot,true);
    assert.equal(h.automation.selectOnly,false);
    assert.equal(h.calls.selected,1);
    assert.equal(h.calls.waits,1);
    assert.equal(h.calls.submitButtons,1);
    assert.equal(h.calls.submits,1);
});

test('a normal run keeps advancing exactly as before',async()=>{
    const h=harness();
    await h.run({});
    assert.equal(h.calls.submits,1);
    assert.equal(h.automation.oneShot,false);
});
