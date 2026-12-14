import os, json, re
from urllib.request import Request, urlopen
from urllib.error import HTTPError

def generate_json(system, data, max_tokens=32768):
    key=os.getenv('GEMINI_API_KEY','').strip()
    if not key: raise ValueError('Gemini API key missing')
    models=list(dict.fromkeys([os.getenv('GEMINI_MODEL','gemini-3.5-flash-lite').strip(), 'gemini-3.1-flash-lite']))
    payload={'systemInstruction':{'parts':[{'text':system}]},'contents':[{'role':'user','parts':[{'text':json.dumps(data,ensure_ascii=False)}]}],'generationConfig':{'responseMimeType':'application/json','maxOutputTokens':max_tokens,'temperature':0.3}}
    for i,model in enumerate(models):
        if not re.fullmatch(r'[a-zA-Z0-9.-]+',model): raise ValueError('Invalid model ID')
        req=Request('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',data=json.dumps(payload).encode(),headers={'x-goog-api-key':key,'Content-Type':'application/json'},method='POST')
        try:
            with urlopen(req,timeout=180) as response: result=json.load(response)
        except HTTPError as exc:
            if exc.code in (403,404,429,500,503) and i+1<len(models): continue
            raise
        candidate=result['candidates'][0]
        if candidate.get('finishReason')!='STOP': raise ValueError('Incomplete Gemini response')
        return json.loads(''.join(p.get('text','') for p in candidate['content']['parts'] if not p.get('thought')))
