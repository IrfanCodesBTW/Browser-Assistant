const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(`${__dirname}/content.js`,'utf8');
function harness(oneShot){
    const automation={running:true,paused:false,runId:1,processed:new Set(),completed:0,error:'',currentSignature:'',oneShot};
    const clicks={button:0,advance:0,proceed:0};
    const states=[];
    const ctx=vm.createContext({automation,
        updateAutomationUI(){},
        waitForAdvanceOrTransition:async()=>{
            if(oneShot) return transition;
            return {advance:{click(){clicks.advance++;}},context:{}};
        },
        waitForPracticeTransition:async()=>transition,
        saveCourseResume(){ctx.savedCourse=true;},
        automationPolicy:{canExecute:()=>true},
        stopAutomation:state=>{automation.running=false;automation.state=state;states.push(state);}});
    let transition=null;
    const start=source.indexOf('    async function submitPracticeAnswer(');
    vm.runInContext(source.slice(start,source.indexOf('    async function startPracticeAutomation(',start)),ctx);
    const submit=(button,question)=>ctx.submitPracticeAnswer(question,button,1,{});
    return {ctx,automation,clicks,states,submit,setTransition:t=>{transition=t;},resume:()=>{automation.running=true;}};
}

test('one-shot mode confirms the submission and never clicks Next',async()=>{
    const h=harness(true);
    const advance={click(){h.clicks.advance++;}};
    h.setTransition({advance});
    const result=await h.submit({click(){h.clicks.button++;}},{signature:'q1'});
    assert.equal(h.clicks.button,1);
    assert.equal(h.clicks.advance,0,'Shift+4 must not open the next question');
    assert.equal(h.automation.completed,1);
    assert.equal(h.automation.state,'COMPLETED');
    assert.equal(result,false);
    assert.ok(h.automation.processed.has('q1'));
});

test('one-shot mode stops COMPLETEd when the portal auto-advances',async()=>{
    const h=harness(true);
    h.setTransition('next');
    await h.submit({click(){}},{signature:'q1'});
    assert.equal(h.automation.state,'COMPLETED');
});

test('one-shot mode reports an unconfirmed submission without advancing',async()=>{
    const h=harness(true);
    h.setTransition(false);
    await h.submit({click(){}},{signature:'q1'});
    assert.equal(h.automation.state,'PAUSED');
    assert.match(h.automation.error,/did not confirm the submission/);
    h.resume();
    h.setTransition({blocked:'Attempt expired'});
    await h.submit({click(){}},{signature:'q1'});
    assert.equal(h.automation.error,'Attempt expired');
});

test('one-shot mode never clicks the course Proceed control',async()=>{
    const h=harness(true);
    h.setTransition({proceed:{click(){h.clicks.proceed++;}},context:{}});
    await h.submit({click(){}},{signature:'q1'});
    assert.equal(h.clicks.proceed,0);
    assert.equal(h.automation.state,'COMPLETED');
    assert.equal(h.ctx.savedCourse,undefined);
});

test('normal automation still advances to the next question',async()=>{
    const h=harness(false);
    h.setTransition('next');
    const result=await h.submit({click(){h.clicks.button++;}},{signature:'q1'});
    assert.equal(h.clicks.advance,1);
    assert.equal(h.automation.completed,1);
    assert.deepEqual(h.states,[]);
    assert.equal(result,true);
});

test('normal automation still clicks the course Proceed control',async()=>{
    const h=harness(false);
    h.setTransition(null);
    h.ctx.waitForAdvanceOrTransition=async()=>({proceed:{click(){h.clicks.proceed++;}},context:{}});
    const result=await h.submit({click(){}},{signature:'q1'});
    assert.equal(h.clicks.proceed,1);
    assert.equal(h.ctx.savedCourse,true);
    assert.equal(result,false);
});
