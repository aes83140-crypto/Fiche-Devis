/* Lien entre « Planning Astreinte » et Supabase.
   - astreintes_plannings : planning complet (congés compris), lisible par l'administrateur seul.
   - astreintes : ce que voient les techniciens, créneaux TM1/TM2 et noms seulement. */
(function(){
  function boite(titre, texte, champs, ok){
    return new Promise(res => {
      const dlg = document.createElement('dialog');
      dlg.style.cssText = 'border:0;border-radius:14px;padding:22px;width:min(400px,calc(100vw - 40px));box-sizing:border-box;color:#1d1f22;font-family:inherit;box-shadow:0 24px 60px rgba(0,0,0,.35)';
      const f = document.createElement('form'); f.method = 'dialog';
      const h = document.createElement('h2'); h.textContent = titre; h.style.cssText = 'margin:0 0 6px;font-size:17px'; f.appendChild(h);
      const p = document.createElement('p'); p.textContent = texte; p.style.cssText = 'margin:0 0 14px;font-size:14px;line-height:1.45;color:#4a4c48;white-space:pre-line'; f.appendChild(p);
      const ins = champs.map(c => {
        const l = document.createElement('label'); l.textContent = c.label; l.style.cssText = 'display:block;font-size:13px;font-weight:600;margin-bottom:12px';
        const i = document.createElement('input'); i.type = c.type; i.required = true; i.autocomplete = c.auto || 'off'; if(c.min) i.minLength = c.min; i.maxLength = c.max || 200;
        i.style.cssText = 'display:block;width:100%;box-sizing:border-box;height:42px;margin-top:5px;padding:0 11px;border:1px solid #8a8c87;border-radius:8px;font:inherit;font-size:15px';
        l.appendChild(i); f.appendChild(l); return i;
      });
      const r = document.createElement('div'); r.style.cssText = 'display:flex;gap:10px;margin-top:6px';
      const bt = (t, fort) => { const b = document.createElement('button'); b.textContent = t; b.style.cssText = 'flex:1;height:42px;border-radius:8px;font:inherit;font-size:14px;font-weight:600;cursor:pointer;border:1px solid #1f4e8c;' + (fort ? 'background:#1f4e8c;color:#fff' : 'background:#fff;color:#1f4e8c'); r.appendChild(b); return b; };
      const non = bt('Annuler'); non.type = 'button'; const oui = bt(ok, true); oui.type = 'submit';
      f.appendChild(r); dlg.appendChild(f); document.body.appendChild(dlg);
      let v = null;
      non.onclick = () => dlg.close();
      f.onsubmit = () => { v = ins.map(i => i.value); };
      dlg.addEventListener('close', () => { dlg.remove(); res(v); });
      dlg.showModal();
    });
  }
  async function connexion(){
    if(!window.recordAdminLogin) throw new Error('Connexion indisponible : config.js non chargé');
    if(window.recordAdminPret) await window.recordAdminPret();
    if(window.recordAdminToken()) return true;
    const v = await boite('Connexion administrateur', "Même compte que dans ⚙️ Administration. Tu restes connecté 30 jours sur cet appareil.", [
      { label:'E-mail', type:'email', auto:'username' }, { label:'Mot de passe', type:'password', auto:'current-password' }], 'Se connecter');
    if(!v) return false;
    let ok; try{ ok = await window.recordAdminLogin(v[0], v[1]); }catch(e){ throw new Error('Pas de connexion à Supabase'); }
    if(!ok) throw new Error('E-mail ou mot de passe refusé');
    return true;
  }
  async function api(chemin, opt){
    if(window.recordAdminPret) await window.recordAdminPret();
    if(!window.recordAdminToken()) throw new Error('Session expirée : reconnecte-toi');
    let r;
    try{
      r = await fetch(window.RECORD_SUPABASE_URL + '/rest/v1/' + chemin, Object.assign({ cache:'no-store' }, opt, {
        headers: Object.assign({ apikey: window.RECORD_SUPABASE_KEY, Authorization:'Bearer ' + window.recordAdminToken(), 'Content-Type':'application/json' }, opt.headers) }));
    }catch(e){ throw new Error('Pas de connexion à Supabase'); }
    if(r.status === 401){ window.recordAdminLogout(); throw new Error('Session expirée : recommence'); }
    if(r.status === 403) throw new Error("Ce compte n'a pas le droit de publier");
    if(!r.ok) throw new Error('Supabase a répondu ' + r.status);
    const t = await r.text(); return t ? JSON.parse(t) : null;
  }
  async function demandeCode(){
    const v = await boite("Code d'accès des techniciens", "Choisis le code à donner à tes techniciens (8 caractères minimum). Il remplace l'ancien : les tablettes le redemanderont.", [{ label:'Nouveau code', type:'text', min:8, max:60 }], 'Enregistrer');
    if(!v) return false;
    const c = v[0].trim(); if(c.length < 8) throw new Error('Code trop court (8 caractères minimum)');
    await api('rpc/astreintes_code_definir', { method:'POST', body: JSON.stringify({ p_code: c }) });
    return true;
  }
  window.recordAstreintes = {
    connexion,
    connecte(){ return !!(window.recordAdminToken && window.recordAdminToken()); },
    liste(){ return api('astreintes_plannings?select=id,maj,client:data->>client&order=maj.desc', { method:'GET' }); },
    async ouvrir(id){ return (await api('astreintes_plannings?select=id,maj,data&id=eq.' + id, { method:'GET' }))[0] || null; },
    /* maj = version connue : renvoie la nouvelle, ou null si un autre poste a enregistré entre-temps. */
    async enregistrer(id, data, maj){
      const corps = { data, maj: new Date().toISOString() }, h = { Prefer:'return=representation' };
      const r = maj
        ? await api('astreintes_plannings?select=maj&id=eq.' + id + '&maj=eq.' + encodeURIComponent(maj), { method:'PATCH', headers:h, body: JSON.stringify(corps) })
        : await api('astreintes_plannings?select=maj', { method:'POST', headers:h, body: JSON.stringify(Object.assign({ id }, corps)) });
      return r && r[0] ? r[0].maj : null;
    },
    supprimer(id){ return api('astreintes_plannings?id=eq.' + id, { method:'DELETE', headers:{ Prefer:'return=minimal' } }); },
    /* true si publié, false si annulé ; lève une erreur lisible sinon. */
    async publier(agence, data){
      if(!(await connexion())) return false;
      if(!(await api('rpc/astreintes_code_existe', { method:'POST', body:'{}' })) && !(await demandeCode())) return false;
      await api('astreintes?on_conflict=agence', { method:'POST', headers:{ Prefer:'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ agence, data, maj: new Date().toISOString() }) });
      return true;
    },
    async changerCode(){ return (await connexion()) && (await demandeCode()); },
    async retirer(agence){
      if(!(await connexion())) return false;
      await api('astreintes?agence=eq.' + encodeURIComponent(agence), { method:'DELETE', headers:{ Prefer:'return=minimal' } });
      return true;
    }
  };
})();
