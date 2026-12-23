/* Accès administrateur : il n'y a plus de code ici. L'administrateur se connecte avec
   son e-mail et son mot de passe Supabase (compte créé dans Authentication > Users),
   vérifiés par Supabase lui-même — voir recordAdminLogin plus bas.
   Indice affiché en cas d'erreur de connexion : ne jamais y écrire le mot de passe. */
window.RECORD_ADMIN_HINT = 'Demander le mot de passe à Christophe BATAILLE.';

/* Code de confirmation, demandé avant d'effacer des statistiques ou des avis
   (remise à zéro ou mode gestion). Simple garde-fou contre une fausse manœuvre :
   la vraie protection est la connexion administrateur, exigée par Supabase. */
window.RECORD_RESET_CODE = 'Reset04';

/* Espace partagé Supabase (statistiques + liste des techniciens) — collé une fois
   pour toutes ici : toutes les pages et tablettes le connaissent dès qu'elles
   chargent ce fichier, sans jeton GitHub. */
window.RECORD_SUPABASE_URL = 'https://aviixriaxyoumhxndzdw.supabase.co';
window.RECORD_SUPABASE_KEY = 'sb_publishable_3q4W4qZgUiNjhQrP2DPWQw_BKjNxp06';

/* Version de ce fichier — sert uniquement de repère visuel dans la Console (F12). */
window.RECORD_CONFIG_VERSION = 'v2026-12.7';

/* Connexion administrateur (Supabase Auth). Le mot de passe n'est écrit nulle part :
   Supabase le vérifie et renvoie un jeton d'environ 1 h, renouvelé tout seul pendant
   30 jours sur cet appareil. Ensuite, ou après « Se déconnecter », il faut se reconnecter.
   Sans ce jeton, Supabase refuse de lire les stats et les avis, de les effacer
   et de modifier la liste des techniciens. */
(function(){
  var KEY = 'record-admin-session', DUREE = 30 * 24 * 3600 * 1000;
  var memo = null; // secours si localStorage est bloqué
  function lire(){
    var s = memo;
    try{ s = JSON.parse(localStorage.getItem(KEY) || 'null'); }catch(e){}
    if(s && !(Date.now() < s.fin)){ oublier(); return null; }
    return s;
  }
  function ecrire(s){ memo = s; try{ localStorage.setItem(KEY, JSON.stringify(s)); }catch(e){} }
  function oublier(){ memo = null; try{ localStorage.removeItem(KEY); }catch(e){} }
  try{ sessionStorage.removeItem(KEY); }catch(e){} // ancien format, 1 h par onglet
  function auth(chemin, corps, jeton){
    var h = { apikey: window.RECORD_SUPABASE_KEY, 'Content-Type':'application/json' };
    if(jeton) h.Authorization = 'Bearer ' + jeton;
    return fetch(window.RECORD_SUPABASE_URL + '/auth/v1/' + chemin, { method:'POST', headers:h, body: JSON.stringify(corps || {}) });
  }
  function valide(s, marge){ return !!(s && s.token && Date.now() < s.exp - marge); }
  window.recordAdminToken = function(){ var s = lire(); return valide(s, 60000) ? s.token : null; };
  window.recordAdminEmail = function(){ var s = lire(); return (s && window.recordAdminToken()) ? s.email : ''; };
  window.recordAdminLogout = function(){
    var s = lire(); oublier();
    if(s && s.token) auth('logout?scope=local', {}, s.token).catch(function(){});
  };
  /* Renvoie true si l'e-mail et le mot de passe sont acceptés, false sinon ;
     lève une erreur si Supabase est injoignable (réseau). */
  window.recordAdminLogin = async function(email, password){
    var r = await auth('token?grant_type=password', { email:String(email || '').trim(), password:String(password || '') });
    if(!r.ok) return false;
    var d = await r.json();
    if(!d || !d.access_token) return false;
    ecrire({ token:d.access_token, refresh:d.refresh_token, exp: Date.now() + (d.expires_in || 3600) * 1000, fin: Date.now() + DUREE, email:(d.user && d.user.email) || email });
    return true;
  };
  /* Renouvelle le jeton s'il expire dans moins de 5 min. À attendre avant de demander une
     connexion. Un seul onglet à la fois : un jeton de renouvellement ne sert qu'une fois. */
  async function renouveler(){
    var s = lire();
    if(!s || !s.refresh || valide(s, 300000)) return;
    try{
      var r = await auth('token?grant_type=refresh_token', { refresh_token:s.refresh });
      var n = lire();
      if(!n || n.refresh !== s.refresh) return; // déconnecté ou reconnecté entre-temps
      if(r.status === 400 || r.status === 401 || r.status === 403){ oublier(); return; }
      if(!r.ok) return;
      var d = await r.json();
      if(d && d.access_token) ecrire({ token:d.access_token, refresh:d.refresh_token || s.refresh, exp: Date.now() + (d.expires_in || 3600) * 1000, fin:s.fin, email:s.email });
    }catch(e){} // hors réseau : la session est gardée, nouvel essai plus tard
  }
  var enCours = null;
  window.recordAdminPret = function(){
    if(!enCours){
      var p = navigator.locks ? navigator.locks.request('record-admin', renouveler) : renouveler();
      enCours = Promise.resolve(p).catch(function(){}).then(function(){ enCours = null; return !!window.recordAdminToken(); });
    }
    return enCours;
  };
  window.recordAdminPret();
  setInterval(window.recordAdminPret, 60000);
  document.addEventListener('visibilitychange', function(){ if(document.visibilityState === 'visible') window.recordAdminPret(); });
  window.addEventListener('online', window.recordAdminPret);
})();

/* Accès à l'application : un code par personne, tapé une seule fois pour lier l'appareil.
   L'appareil reste lié sans limite de durée : seul le responsable le coupe (page « Accès »).
   Hors réseau, un appareil déjà lié s'ouvre normalement. Le verrou s'active depuis la page
   « Accès » ; tant qu'il ne l'est pas, l'appli reste ouverte à tous. */
(function(){
  var K = 'record-acces', KV = 'record-acces-verrou', KC = 'record-acces-lien', file = Promise.resolve(), page = decodeURIComponent(location.pathname);
  var exclue = /(Planning Astreinte\.dc|archives|acces|reset)(\.html)?$/.test(page); // pages protégées par le mot de passe du responsable
  var ecran = null, memo = null, parti = false, clic = false, libre = false; // clic : lien reçu par mail, on attend que la personne appuie ; libre : écran ouvert depuis l'accueil, refermable
  function ls(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
  function met(k, v){ try{ v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); }catch(e){} }
  function lien(){ try{ return JSON.parse(ls(K) || 'null') || memo; }catch(e){ return memo; } }
  function garde(l){ memo = l; met(K, l ? JSON.stringify(l) : null); }
  function admin(){ try{ var s = JSON.parse(ls('record-admin-session') || 'null'); return !!(s && Date.now() < s.fin); }catch(e){ return false; } }
  function jeton(){ var l = lien(); return l ? l.jeton : null; }
  // réponse attendue 10 s au plus : au-delà, on fait comme sans réseau
  function rpc(nom, corps){
    var ctl = window.AbortController ? new AbortController() : null, t;
    return Promise.race([ appel(nom, corps, ctl && ctl.signal), new Promise(function(_, ko){ t = setTimeout(function(){ ko(new Error('trop long')); if(ctl) ctl.abort(); }, 10000); }) ]).finally(function(){ clearTimeout(t); });
  }
  async function appel(nom, corps, signal){
    var a = window.recordAdminPret && await window.recordAdminPret() && window.recordAdminToken();
    var r = await fetch(window.RECORD_SUPABASE_URL + '/rest/v1/rpc/' + nom, { method:'POST', cache:'no-store', signal:signal || undefined,
      headers:{ apikey: window.RECORD_SUPABASE_KEY, Authorization:'Bearer ' + (a || window.RECORD_SUPABASE_KEY), 'Content-Type':'application/json' }, body: JSON.stringify(corps) });
    if(!r.ok) throw new Error('http ' + r.status);
    return r.json();
  }
  function appareil(){
    var u = navigator.userAgent, t = navigator.maxTouchPoints > 1;
    var n = /iPad/.test(u) || (/Macintosh/.test(u) && t) ? 'iPad' : /iPhone/.test(u) ? 'iPhone' : /Android/.test(u) ? (/Mobile/.test(u) ? 'Téléphone Android' : 'Tablette Android') : /Windows/.test(u) ? 'PC Windows' : /Mac/.test(u) ? 'Mac' : 'Appareil';
    var app = navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    return n + (app ? ' (icône)' : ' (navigateur)');
  }
  var style = document.createElement('style');
  style.textContent = 'html.record-verrou body{visibility:hidden!important;overflow:hidden!important}html.record-verrou body *{visibility:hidden!important}' +
    '#record-verrou{position:fixed;inset:0;z-index:2147483000;overflow:auto;display:flex;background:#EDEFF3;color:#12171C;padding:20px;box-sizing:border-box;font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}' +
    '#record-verrou .b{margin:auto;width:100%;max-width:400px;box-sizing:border-box;background:#fff;border:1px solid #E3E6EB;border-radius:18px;padding:28px 24px;box-shadow:0 12px 30px -20px rgba(18,23,28,.45)}' +
    '#record-verrou img{display:block;height:34px;margin:0 auto 22px}#record-verrou h1{font-size:21px;margin:0 0 6px;text-align:center;color:#1E3448}#record-verrou p{margin:0 0 18px;text-align:center;color:#5A646E}' +
    '#record-verrou label{display:block;font-size:13px;font-weight:600;color:#5A646E;margin:0 0 5px}#record-verrou input{display:block;width:100%;box-sizing:border-box;height:54px;margin:0 0 12px;padding:0 14px;border:1px solid #8A939C;border-radius:12px;font:inherit;font-size:17px;color:#12171C;background:#fff}' +
    '#record-verrou input.code{font:700 24px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.1em;text-align:center;text-transform:uppercase}#record-verrou input.code::placeholder{color:#B4BBC3;font-weight:400}#record-verrou input:focus{outline:3px solid #2F5674;outline-offset:-1px}' +
    '#record-verrou button{width:100%;min-height:52px;border:0;border-radius:12px;background:#1E3448;color:#fff;font:inherit;font-weight:700;font-size:16px;cursor:pointer}#record-verrou button:disabled{opacity:.6}#record-verrou button.l{background:none;color:#2F5674;font-weight:600;font-size:14px;margin-top:8px;min-height:44px}#record-verrou button.m{background:#fff;color:#1E3448;border:1px solid #8A939C;margin-top:12px}' +
    '#record-verrou .e{min-height:20px;margin:12px 0 0;color:#B3403A;font-weight:600;font-size:14px;text-align:center}';
  document.documentElement.appendChild(style);
  function ouvre(){
    libre = false;
    document.documentElement.classList.remove('record-verrou');
    if(ecran){ ecran.remove(); ecran = null; }
  }
  function couvre(html){
    document.documentElement.classList.add('record-verrou');
    if(!ecran){ ecran = document.createElement('div'); ecran.id = 'record-verrou'; ecran.setAttribute('role', 'dialog'); ecran.setAttribute('aria-modal', 'true'); ecran.setAttribute('aria-label', "Accès à l'application"); document.documentElement.appendChild(ecran); }
    ecran.innerHTML = '<div class="b"><img src="./record-logo.webp" alt="RECORD">' + html + (libre ? '<button type="button" class="l x">Plus tard</button>' : '') + '</div>';
    if(libre) q('.x').onclick = function(){ ouvre(); window.recordAcces.verifier(); };
  }
  var q = function(s){ return ecran && ecran.querySelector(s); };
  function dit(t){ var e = q('.e'); if(e) e.textContent = t || ''; }
  /* Demande d'un lien par mail. La réponse est la même que l'adresse soit autorisée ou non. */
  function couvreMail(){
    couvre('<h1>Reçois ton accès par mail</h1><p>L\'adresse doit avoir été autorisée par Christophe BATAILLE.</p><form><label for="rv-a">Ton adresse mail</label><input id="rv-a" type="email" inputmode="email" autocomplete="email" autocapitalize="none" maxlength="200" required><button type="submit">Recevoir mon accès</button><div class="e" role="alert"></div></form><button type="button" class="l">J\'ai un code</button>');
    q('.l').onclick = couvreCode;
    q('form').onsubmit = async function(e){
      e.preventDefault(); var b = q('button'), a = q('#rv-a').value.trim(), ctl = window.AbortController ? new AbortController() : null, t = setTimeout(function(){ if(ctl) ctl.abort(); }, 15000);
      b.disabled = true; b.textContent = 'Envoi…'; dit('');
      try{
        var r = await fetch(window.RECORD_SUPABASE_URL + '/functions/v1/acces-mail', { method:'POST', signal:ctl ? ctl.signal : undefined, headers:{ apikey:window.RECORD_SUPABASE_KEY, 'Content-Type':'application/json' }, body: JSON.stringify({ mail:a }) });
        if(r.status === 400){ dit('Cette adresse n\'est pas valable.'); }
        else if(!r.ok) dit('L\'envoi ne marche pas pour le moment. Vois avec Christophe BATAILLE.');
        else if(b.isConnected){ couvreCode(); q('h1').textContent = 'Regarde tes mails'; q('p').textContent = 'Si ton adresse est autorisée, tu reçois un code valable 15 minutes. Pense aux indésirables.'; q('.m').textContent = 'Rien reçu ? Redemander un mail'; return; }
      }catch(x){ dit('Pas de connexion. Réessaie quand tu as du réseau.'); }
      finally{ clearTimeout(t); }
      b.disabled = false; b.textContent = 'Recevoir mon accès';
    };
  }
  /* Lien ouvert depuis le mail : un appui est demandé, car certaines messageries ouvrent les liens toutes seules pour les vérifier. */
  function couvreLien(c){
    clic = true;
    couvre('<h1>Ouvre ton accès</h1><p>Cet appareil sera reconnu les prochaines fois.</p><form><input id="rv-c" type="hidden"><button type="submit">Ouvrir l\'application</button><div class="e" role="alert"></div></form><p style="margin:16px 0 0;font-size:14px">Application installée sur ton écran d\'accueil ? N\'appuie pas ici : ouvre-la et tape le code <b style="white-space:nowrap">' + c.slice(0, 4) + '-' + c.slice(4) + '</b></p><button type="button" class="l">Demander un autre mail</button>');
    q('#rv-c').value = c;
    q('.l').onclick = function(){ clic = false; couvreMail(); };
    q('form').onsubmit = async function(e){ e.preventDefault(); var b = q('button'); b.disabled = true; dit(''); var m = await seul(function(){ return lier(c); }); if(!m){ clic = false; return; } b.disabled = false; dit(/^Ce code/.test(m) ? 'Ce lien a expiré ou a déjà servi. Demande un autre mail.' : m); };
  }
  function verrouille(msg, mdp){
    var champ = q('#rv-c'); if(ecran && q('form') && !mdp && (!msg || ecran.dataset.msg === msg || !champ || champ.value)){ if(msg && champ) dit(msg); return; } // ne pas effacer un code en cours de saisie
    if(mdp) couvre('<h1>Responsable</h1><p>Connecte-toi avec ton compte habituel.</p><form><label for="rv-m">E-mail</label><input id="rv-m" type="email" autocomplete="username" required><label for="rv-p">Mot de passe</label><input id="rv-p" type="password" autocomplete="current-password" required><button type="submit">Se connecter</button><div class="e" role="alert"></div></form><button type="button" class="l">J\'ai un code personnel</button>');
    else couvre('<h1>Entre ton code personnel</h1><p>Il n\'est demandé qu\'une fois sur cet appareil.</p><form><label for="rv-c">Code personnel</label><input id="rv-c" class="code" type="text" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="12" placeholder="XXXX-XXXX" required><button type="submit">Ouvrir l\'application</button><div class="e" role="alert"></div></form><button type="button" class="m">Pas de code ? Le recevoir par mail</button><button type="button" class="l">Connexion responsable</button>');
    ecran.dataset.msg = mdp ? (ecran.dataset.msg || '') : (msg || ''); dit(msg);
    if(q('.m')) q('.m').onclick = couvreMail;
    q('.l').onclick = function(){ if(mdp) couvreCode(); else verrouille('', true); };
    q('form').onsubmit = function(e){ e.preventDefault(); mdp ? parMdp() : parCode(q('#rv-c').value); };
    if(!mdp) q('#rv-c').oninput = function(){ dit(''); };
  }
  function couvreCode(){ var m = ecran ? ecran.dataset.msg : ''; if(ecran) ecran.innerHTML = ''; verrouille(m); }
  async function parMdp(){
    var b = q('button'); b.disabled = true; dit('');
    try{ if(await window.recordAdminLogin(q('#rv-m').value, q('#rv-p').value)){ ouvre(); signale(); return; } dit('E-mail ou mot de passe refusé.'); }
    catch(e){ dit('Pas de connexion. Réessaie quand tu as du réseau.'); }
    if(q('button')) q('button').disabled = false;
  }
  /* Lie l'appareil. Renvoie '' si c'est fait, sinon la raison à afficher. */
  async function lier(saisi){
    var c = String(saisi || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if(c.length !== 8) return 'Le code fait 8 caractères.';
    try{
      var d = await rpc('acces_lier', { p_code:c, p_appareil:appareil() });
      if(d && d.jeton){
        garde({ jeton:d.jeton, nom:d.nom }); ouvre(); annonce(ls(K) ? '✓ Appareil lié à ' + d.nom : "Ouvert, mais ce navigateur n'enregistre rien : le code sera redemandé.", !ls(K)); signale();
        try{ if(navigator.storage && navigator.storage.persist) navigator.storage.persist(); }catch(e){} // demande au navigateur de ne pas effacer l'accès
        return '';
      }
      return d && d.plein ? "Trop d'appareils sont liés à ce code. Vois avec Christophe BATAILLE." : "Ce code n'est pas valable ou a expiré. Vérifie-le ou reçois-en un par mail.";
    }catch(e){ return 'Pas de connexion. Réessaie quand tu as du réseau.'; }
  }
  async function parCode(saisi){
    var b = q('form button'), t = b && b.textContent; if(b){ b.disabled = true; b.textContent = 'Vérification…'; } dit('');
    var m = await lier(saisi);
    if(m && b){ b.disabled = false; b.textContent = t; if(b === q('form button')) dit(m); }
  }
  // une liaison à la fois, tous onglets confondus : le même lien ouvert deux fois ne prend qu'une place
  function seul(f){
    var g = function(){ var p = file.then(f, f); file = p.catch(function(){}); return p; };
    try{ if(navigator.locks){ var parti = false; return navigator.locks.request('record-acces', function(){ parti = true; return f(); }).catch(function(e){ if(parti) throw e; return g(); }); } }catch(e){}
    return g();
  }
  function signale(){ window.dispatchEvent(new Event('record-acces')); }
  function annonce(texte, rate){
    var t = document.createElement('div'); t.setAttribute('role', 'status'); t.textContent = texte;
    t.style.cssText = 'position:fixed;left:50%;top:calc(14px + env(safe-area-inset-top));transform:translateX(-50%);z-index:2147483001;background:' + (rate ? '#9A332D' : '#2F6B38') + ';color:#fff;border-radius:12px;padding:12px 18px;font:600 15px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.25);max-width:86vw';
    document.documentElement.appendChild(t); setTimeout(function(){ t.remove(); }, rate ? 9000 : 4000);
  }
  /* Interroge Supabase ; sans réponse, l'appareil garde son état. Seule une coupure décidée par
     le responsable referme l'appli, et le lien est conservé : s'il rétablit l'accès, rien à retaper. */
  async function etat(){
    var j = jeton(), d = await rpc('acces_etat', { p_jeton:j });
    if(!d || jeton() !== j) return null;
    met(KV, d.obligatoire ? '1' : '0');
    return d;
  }
  async function verifier(){
    if(clic || libre) return;
    if(exclue || admin()) { if(!exclue) ouvre(); return; }
    var d = await etat(); if(d && !admin()) applique(d);
  }
  function applique(d){
    var l = lien();
    if(l && d.ok && l.coupe) garde({ jeton:l.jeton, nom:d.nom });
    if(d.ok || !d.obligatoire || admin()){ var ferme = !!ecran; ouvre(); if(ferme) signale(); return; }
    if(l && !l.coupe){ garde({ jeton:l.jeton, nom:l.nom, coupe:1 }); met('record-astreintes-copie', null); met('record-memos-copie', null); if(ecran) ecran.innerHTML = ''; }
    verrouille(l ? "Cet appareil n'a plus accès. Vois avec Christophe BATAILLE." : '');
  }
  function cleNom(s){ return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean).sort().join(' '); }
  /* Nom de la personne liée à cet appareil, écrit comme dans la liste des techniciens si elle y figure. */
  function technicien(liste){
    var l = lien(); if(!l || l.coupe || !l.nom) return '';
    var k = cleNom(l.nom), t = (liste || []).filter(function(x){ return cleNom(x) === k; })[0];
    return t || l.nom;
  }
  window.recordAcces = { jeton:jeton, lie:function(){ var l = lien(); return !!(l && !l.coupe); }, lierAppareil:function(){ libre = true; couvreMail(); }, responsable:admin, technicien:technicien, nom:function(){ return (lien() || {}).nom || ''; }, rpc:rpc, verifier:function(){ return verifier().catch(function(){}); } };
  /* Liste des techniciens et agences tenue à jour par le responsable ; null si indisponible. */
  window.recordListes = async function(){ try{ return await rpc('listes_lire', { p_jeton:jeton() }); }catch(e){ return null; } };
  if(exclue) return;

  function prendCode(){ // lien personnel …#code=XXXXXXXX : le code est aussitôt retiré de l'adresse
    var m = location.hash.match(/code=([A-Za-z0-9-]+)/); if(!m) return '';
    try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){}
    return m[1];
  }
  function prendLien(){ // lien temporaire reçu par mail …#lien=XXXXXXXX
    var m = location.hash.match(/lien=([A-Za-z0-9]{8})(?![A-Za-z0-9])/); if(!m) return '';
    try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){}
    return m[1].toUpperCase();
  }
  function parMail(c){ var l = lien(); if(l && !l.coupe && l.nom) annonce('Appareil déjà lié à ' + l.nom); else couvreLien(c); }
  function parLien(c){ met(KC, c); return seul(function(){ return relie(c); }); }
  async function relie(c){
    var d = null, m; try{ d = await etat(); }catch(e){ m = /trop long/.test(e.message) && 'Pas de connexion. Réessaie quand tu as du réseau.'; } // l'état du verrou est toujours relu : la valeur gardée peut être périmée
    if(d && d.ok){ met(KC, null); applique(d); annonce('Appareil déjà lié à ' + d.nom); return; }
    if(!d && jeton() && !lien().coupe){ ouvre(); return; } // panne : appareil lié, état gardé ; le lien sera repris au prochain passage
    if(!m) m = await lier(c);
    if(!m || !/^Pas/.test(m)) met(KC, null);
    if(!m) return;
    if(ls(KV) === '1' && !admin()){ if(d) applique(d); verrouille(m); if(q('#rv-c') && !q('#rv-c').value) q('#rv-c').value = c; }
    else { ouvre(); annonce('Appareil non lié. ' + m, true); }
  }
  var code = prendCode() || ls(KC) || '', l0 = lien();
  var recu = prendLien();
  if(recu && !admin() && !(l0 && !l0.coupe)) couvreLien(recu);
  else if(code && !(l0 && !l0.coupe)){ if(!admin()) couvre('<p style="margin:0" role="status">Ouverture…</p>'); if(ls(KV) !== '1') setTimeout(function(){ if(ecran && !q('form')) ouvre(); }, 3000); parLien(code); }
  else {
    if(!admin() && !(l0 && !l0.coupe)){
      if(ls(KV) === '1') verrouille(l0 ? "Cet appareil n'a plus accès. Vois avec Christophe BATAILLE." : '');
      else if(ls(KV) == null && navigator.onLine !== false){ // premier passage : on attend de savoir si le verrou est activé
        couvre('<p style="margin:0" role="status">Ouverture…</p>');
        setTimeout(function(){ if(ecran && !q('form')) ouvre(); }, 3000);
      }
    }
    (code ? parLien(code) : verifier()).catch(function(){ if(ecran && !q('form')) ouvre(); });
  }
  window.addEventListener('hashchange', function(){ var m = prendLien(), c = prendCode(); if(m) parMail(m); else if(c) parLien(c); });
  document.addEventListener('visibilitychange', function(){ if(document.visibilityState === 'visible') window.recordAcces.verifier(); });
  window.addEventListener('online', window.recordAcces.verifier);
})();

/* Contrôle de version : chaque page compare sa version (repère vAAAA-MM.N en bas de page)
   à celle en ligne, à l'ouverture et à chaque retour sur l'appli. Si elle est dépassée,
   un bandeau propose d'actualiser. Rien à maintenir : on relit simplement la page en ligne. */
(function(){
  var RE = /v\d{4}-\d{2}\.\d+/;
  var dernier = 0, bandeau = null;
  function num(v){ var m = /v(\d{4})-(\d{2})\.(\d+)/.exec(v || ''); return m ? (+m[1])*1e6 + (+m[2])*1e4 + (+m[3]) : 0; }
  function versionLocale(){
    var els = document.querySelectorAll('div');
    for(var i = els.length - 1; i >= 0; i--){
      var t = (els[i].textContent || '').trim();
      if(t.length < 16 && /^v\d{4}-\d{2}\.\d+$/.test(t)) return t;
    }
    return '';
  }
  function saisieEnCours(){
    var ch = document.querySelectorAll('input[type=text],input[type=number],input[type=email],input[type=tel],textarea');
    for(var i = 0; i < ch.length; i++){ if(ch[i].value && ch[i].value.trim() && ch[i].offsetParent) return true; }
    return false;
  }
  async function actualiser(){
    if(saisieEnCours() && !confirm("Une fiche est en cours de saisie : elle sera effacée.\nEnvoie-la d'abord si besoin.\n\nActualiser quand même ?")) return;
    try{
      if('serviceWorker' in navigator){ var regs = await navigator.serviceWorker.getRegistrations(); for(var r of regs){ await r.unregister(); } }
      if(window.caches){ var ks = await caches.keys(); for(var k of ks){ await caches.delete(k); } }
    }catch(e){}
    location.reload();
  }
  function montrer(v){
    if(bandeau) return;
    bandeau = document.createElement('div');
    bandeau.setAttribute('role', 'status');
    bandeau.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:99999;max-width:520px;margin:0 auto;display:flex;align-items:center;gap:12px;background:#1E3448;color:#fff;border-radius:14px;padding:12px 14px;box-shadow:0 8px 28px rgba(0,0,0,.28);font:600 14px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;';
    var txt = document.createElement('div');
    txt.style.cssText = 'flex:1;min-width:0;';
    txt.textContent = 'Nouvelle version disponible (' + v + ')';
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = 'Actualiser';
    b.style.cssText = 'flex-shrink:0;min-height:44px;padding:0 16px;border:0;border-radius:10px;background:#fff;color:#1E3448;font:700 14px/1 inherit;font-family:inherit;cursor:pointer;';
    b.onclick = actualiser;
    bandeau.appendChild(txt); bandeau.appendChild(b);
    document.body.appendChild(bandeau);
  }
  async function verifier(){
    if(location.protocol !== 'https:' && location.protocol !== 'http:') return;
    if(Date.now() - dernier < 60000) return;
    dernier = Date.now();
    var locale = versionLocale();
    if(!locale || !navigator.onLine) return;
    try{
      var u = location.pathname + (location.pathname.indexOf('?') < 0 ? '?' : '&') + 'vc=' + Date.now();
      var r = await fetch(u, { cache:'no-store' });
      if(!r.ok) return;
      var html = await r.text();
      var tags = html.match(/>\s*(v\d{4}-\d{2}\.\d+)\s*</g);
      if(!tags) return;
      var enLigne = RE.exec(tags[tags.length - 1])[0];
      if(num(enLigne) > num(locale)) montrer(enLigne);
    }catch(e){}
  }
  function lancer(){ setTimeout(verifier, 1500); }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lancer); else lancer();
  document.addEventListener('visibilitychange', function(){ if(document.visibilityState === 'visible') verifier(); });
  window.addEventListener('online', verifier);
})();
