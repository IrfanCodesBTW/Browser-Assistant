const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function background({granted,fetchError}={}) {
    let listener;
    const chrome={alarms:{create(){},onAlarm:{addListener(){}}},
        runtime:{id:'ours',onInstalled:{addListener(){}},onMessage:{addListener(fn){listener=fn;}},getManifest:()=>({version:'test'})},
        tabs:{query:async()=>[],sendMessage:async()=>{}},
        permissions:{contains:async()=>granted}};
    const ctx=vm.createContext({chrome,URL,importScripts(){},AbortSignal:{timeout:()=>({})},console,
        fetch:async()=>{if(fetchError)throw fetchError;return {ok:true,headers:{get:()=>'image/png'}};}});
    vm.runInContext(fs.readFileSync(`${__dirname}/background.js`,'utf8'),ctx);
    const sender={id:'ours',url:'https://learning.ccbp.in/practice/x',tab:{id:7,windowId:3,url:'https://learning.ccbp.in/practice/x'}};
    return request=>new Promise(resolve=>listener(request,sender,resolve));
}
const chart='https://new-assets.ccbp.in/frontend/content/dsa/Traversalmcq9.png';

test('a blocked chart download names the Chrome site-access setting instead of "Failed to fetch"',async()=>{
    const send=background({granted:false,fetchError:new TypeError('Failed to fetch')});
    const result=await send({action:'questionImage',url:chart});
    assert.match(result.error,/new-assets\.ccbp\.in/);
    assert.match(result.error,/chrome:\/\/extensions/);
    assert.match(result.error,/Site access/);
    assert.match(result.error,/On all sites/);
});

test('a chart download that fails with access granted reports the host, not a settings change',async()=>{
    const send=background({granted:true,fetchError:new TypeError('Failed to fetch')});
    const result=await send({action:'questionImage',url:chart});
    assert.match(result.error,/could not be downloaded from new-assets\.ccbp\.in/);
    assert.doesNotMatch(result.error,/chrome:\/\/extensions/);
});

test('charts still cannot be read from an unauthorized sender or a non-web address',async()=>{
    const send=background({granted:true});
    assert.match((await send({action:'questionImage',url:'file:///etc/passwd'})).error,/not authorized/);
    assert.match((await send({action:'questionImage',url:'https://user:pass@example.test/a.png'})).error,/not authorized/);
});
