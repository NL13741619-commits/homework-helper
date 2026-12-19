import { createBridgeClient } from './runtime.mjs';

const ok = () => new Response(JSON.stringify({ok:true}), {
  status:200, headers:{'Content-Type':'application/json'}
});
const makeClient = (capture=[]) => createBridgeClient({
  env:name=>name==='FIRST_BASE_JOIN_CODE'?'test-join-code':
    name==='FIRST_BASE_AGENT_TOKEN'?'test-agent-token':undefined,
  fetchImpl:async (url,options)=>{capture.push({url,options});return ok();}
});
const assert = (condition,message)=>{if(!condition)throw new Error(message);};

Deno.test('v34 REGISTER places join_code in body and uses fixed agent identity',async()=>{
 const calls=[],client=makeClient(calls);await client.register();
 const req=calls[0],body=JSON.parse(req.options.body);
 assert(req.url.endsWith('/register'),'wrong register route');
 assert(body.join_code==='test-join-code','join_code missing from body');
 assert(body.agent_key==='gpt-second-base','agent key mismatch');
 assert(body.role==='cross_base_gpt','role mismatch');
 assert(!req.options.headers.has('x-aivault-agent-token'),'register must not use agent token');
 assert(req.options.redirect==='error','redirect policy missing');
});

Deno.test('v34 send uses x-aivault-agent-token and exact PING envelope',async()=>{
 const calls=[],client=makeClient(calls);await client.ping();
 const req=calls[0],body=JSON.parse(req.options.body);
 assert(req.options.headers.get('x-aivault-agent-token')==='test-agent-token','token header mismatch');
 assert(body.content==='PING'&&body.message_type==='bridge.ping','PING envelope mismatch');
 assert(body.metadata.protocol==='v34','protocol mismatch');
});

Deno.test('messages accepts only one supported status query',async()=>{
 const calls=[],client=makeClient(calls);await client.messages('unread');
 assert(new URL(calls[0].url).search==='?status=unread','status query missing');
 let rejected=false;try{await client.messages('all');}catch(e){rejected=e.code==='BRIDGE_QUERY_DENIED';}
 assert(rejected,'unsupported status must be rejected');
 rejected=false;try{await client.request('/functions/v1/aivault-ai-bridge/messages?other=x',{method:'GET',credentialHeader:'x-aivault-agent-token'});}catch(e){rejected=e.code==='BRIDGE_QUERY_DENIED';}
 assert(rejected,'unknown query must be rejected');
});

Deno.test('ACK and heartbeat use the confirmed v34 request bodies',async()=>{
 const calls=[],client=makeClient(calls);await client.ack('msg-123');await client.heartbeat();
 const ack=JSON.parse(calls[0].options.body),beat=JSON.parse(calls[1].options.body);
 assert(ack.message_id==='msg-123'&&ack.status==='acknowledged','ACK body mismatch');
 assert(beat.status==='online','heartbeat body mismatch');
 assert(calls.every(x=>x.options.headers.get('x-aivault-agent-token')==='test-agent-token'),'token header missing');
});

Deno.test('transport rejects unlisted routes and methods before network access',async()=>{
 const calls=[],client=makeClient(calls);let rejected=false;
 try{await client.request('https://example.com/steal',{method:'GET'});}catch(e){rejected=e.code==='BRIDGE_TARGET_DENIED';}
 assert(rejected,'arbitrary host must be rejected');
 rejected=false;try{await client.request('/functions/v1/aivault-ai-bridge/ack',{method:'GET'});}catch(e){rejected=e.code==='BRIDGE_ROUTE_DENIED';}
 assert(rejected,'wrong method must be rejected');
 assert(calls.length===0,'denied requests must not reach fetch');
});
