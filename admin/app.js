(function(){
  if (/(^|\.)dubaiconnectinglegal\.com$/.test(location.hostname) || /github\.io$/.test(location.hostname)) {
    location.replace("https://dubai-crm-production-9ee9b171.up.railway.app/admin/");
    return;
  }

  var TOKEN_KEY = "dc_crm_token";
  var USER_KEY = "dc_crm_user";
  var SEEN_KEY = "dc_crm_seen";
  var LABELS = {
    consulta:"Consulta", contactado:"Contactado", propuesta:"Propuesta", documentos:"Documentos",
    pago:"Pago", empresa:"Empresa", visa:"Visa", banco:"Banco", cliente:"Cliente", perdido:"Perdido"
  };
  var INV = {borrador:"Borrador", enviada:"Enviada", pagada:"Pagada", vencida:"Vencida", anulada:"Anulada"};
  var QUAL = {"":"Sin calificar", bueno:"Bueno", regular:"Regular", no_califica:"No califica"};
  var LOST = {"":"—", precio:"Precio", no_responde:"No responde", otra_firma:"Otra firma", solo_averiguaba:"Solo averiguaba", otro:"Otro"};
  var TAB_TITLES = {hoy:"Hoy", leads:"Leads", facturacion:"Facturación", campanas:"Campañas", importar:"Importar", equipo:"Equipo"};
  var leads = [], invoices = [], stats = {}, hoy = {}, users = [], events = [];
  var tab = "hoy";
  var idleTimer = 0;
  var pollTimer = 0;

  function token(){ return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || ""; }
  function setToken(v){
    if(v){ localStorage.setItem(TOKEN_KEY, v); sessionStorage.setItem(TOKEN_KEY, v); }
    else { localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_KEY); }
  }
  function wait(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  async function fetchRetry(url, opt){
    var lastErr;
    for(var i=0;i<3;i++){
      try{
        var r = await fetch(url, opt);
        if(r.status >= 500 && i < 2){ await wait(600*(i+1)); continue; }
        return r;
      }catch(err){
        lastErr = err;
        if(i===2) throw err;
        await wait(600*(i+1));
      }
    }
    throw lastErr || new Error("fail");
  }
  function auth(){ return { "Content-Type":"application/json", Authorization:"Bearer " + token() }; }
  function fmt(ts){
    if(!ts) return "—";
    try { return new Date(ts).toLocaleString("es", {dateStyle:"short", timeStyle:"short"}); }
    catch(e){ return ""; }
  }
  function fmtDay(ts){
    if(!ts) return "";
    var d = new Date(ts);
    return d.toISOString().slice(0,10);
  }
  function money(n, c){
    return (c||"USD") + " " + Number(n||0).toLocaleString("es", {minimumFractionDigits:0, maximumFractionDigits:2});
  }
  function esc(s){
    return String(s||"").replace(/[&<>"]/g, function(c){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]); });
  }
  function toast(msg){
    var el = document.getElementById("toast");
    el.hidden = false;
    el.textContent = msg;
    setTimeout(function(){ el.hidden = true; }, 5000);
  }
  async function api(path, opt){
    var r = await fetchRetry(path, opt);
    var data = await r.json().catch(function(){ return {}; });
    if(r.status === 401){ setToken(""); showLogin(); throw new Error("auth"); }
    if(!r.ok) throw new Error(data.error || "fail");
    return data;
  }
  function bumpIdle(){
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function(){
      setToken("");
      showLogin();
    }, 45 * 60 * 1000);
  }
  function showLogin(){
    document.getElementById("login").style.display = "grid";
    document.getElementById("app").classList.remove("on");
    document.getElementById("pass").value = "";
    clearInterval(pollTimer);
  }
  function showApp(){
    document.getElementById("login").style.display = "none";
    document.getElementById("app").classList.add("on");
    var who = localStorage.getItem(USER_KEY) || "equipo";
    document.getElementById("who").textContent = "Sesión de " + who;
    bumpIdle();
    startPoll();
  }
  function setTab(name){
    tab = name;
    document.getElementById("tab-title").textContent = TAB_TITLES[name] || name;
    ["hoy","leads","facturacion","campanas","importar","equipo"].forEach(function(id){
      document.getElementById("view-"+id).hidden = id !== name;
    });
    Array.prototype.forEach.call(document.querySelectorAll("#nav button"), function(b){
      b.classList.toggle("on", b.getAttribute("data-tab") === name);
    });
    render();
  }
  function bars(pairs){
    var max = 1;
    (pairs||[]).forEach(function(p){ if(p[1]>max) max=p[1]; });
    return (pairs&&pairs.length ? pairs.map(function(p){
      return '<div class="bar-row"><span title="'+esc(p[0])+'">'+esc(p[0])+'</span><b>'+p[1]+'</b><div class="track"><i style="width:'+(p[1]*100/max)+'%"></i></div></div>';
    }).join("") : '<p class="muted">Sin datos todavía</p>');
  }
  function leadRows(rows){
    if(!rows.length) return '<div class="empty">No hay leads en esta vista.</div>';
    return '<table><thead><tr><th>Fecha</th><th>Nombre</th><th>Contacto</th><th>Actividad</th><th>Campaña</th><th>Próximo paso</th><th>Estado</th></tr></thead><tbody>' +
      rows.map(function(l){
        return '<tr data-id="'+esc(l.id)+'"><td>'+fmt(l.created_at)+'</td><td>'+esc(l.name)+(l.duplicate?' <span class="dup">duplicado</span>':'')+(l.imported?' <span class="dup">importado</span>':'')+'</td><td>'+esc(l.phone||l.email)+'</td><td>'+esc(l.activity)+'</td><td>'+esc(l.utm_campaign||l.utm_source||"—")+'</td><td>'+esc(l.next_step||"—")+'<br><span class="muted">'+fmt(l.next_step_at)+'</span></td><td><span class="st '+esc(l.status)+'">'+(LABELS[l.status]||l.status)+'</span></td></tr>';
      }).join("") + '</tbody></table>';
  }

  function renderHoy(){
    var s = stats;
    var b = s.billing || {};
    document.getElementById("view-hoy").innerHTML =
      '<div class="kpis">' +
        kpi(s.today||0, "Leads hoy") + kpi(s.uncontacted||0, "Sin contactar") + kpi(s.overdue||0, "Seguimientos vencidos") +
        kpi(s.clientes||0, "Clientes") + kpi(s.avg_response_min==null?"—":s.avg_response_min+" min", "1ª respuesta") +
        kpi(money(b.cobrado), "Cobrado") + kpi(money(b.pendiente), "Por cobrar") + kpi(money(b.vencido), "Facturas vencidas") +
      '</div>' +
      '<div class="splits"><div class="panel"><h3>Actividades</h3><div class="bars">'+bars(s.byActivity)+'</div></div>' +
      '<div class="panel"><h3>Campañas</h3><div class="bars">'+bars(s.byCampaign)+'</div></div></div>' +
      panelTable("Sin contactar", hoy.sin_contactar||[]) +
      panelTable("Seguimiento de hoy y vencidos", hoy.seguimiento||[]) +
      '<div class="panel"><h3>Facturas vencidas</h3>'+invoiceTable(hoy.facturas_vencidas||[])+'</div>';
  }
  function kpi(v, l){ return '<div class="kpi"><b>'+v+'</b><small>'+l+'</small></div>'; }
  function panelTable(title, rows){
    return '<div class="panel"><h3>'+title+'</h3>'+leadRows(rows)+'</div>';
  }
  function renderLeads(){
    document.getElementById("view-leads").innerHTML =
      '<div class="panel"><div class="tools">' +
        '<input id="q" placeholder="Buscar nombre, mail, teléfono, actividad, campaña…">' +
        '<select id="filtro"><option value="todos">Todos los estados</option>' +
          Object.keys(LABELS).map(function(k){ return '<option value="'+k+'">'+LABELS[k]+'</option>'; }).join("") +
        '</select>' +
        '<button class="ghost" type="button" id="csv">Exportar CSV</button>' +
      '</div><div id="tabla-leads"></div></div>';
    document.getElementById("q").oninput = renderLeadTable;
    document.getElementById("filtro").onchange = renderLeadTable;
    document.getElementById("csv").onclick = exportCsv;
    renderLeadTable();
  }
  function filteredLeads(){
    var qEl = document.getElementById("q");
    var fEl = document.getElementById("filtro");
    var q = qEl ? qEl.value.trim().toLowerCase() : "";
    var st = fEl ? fEl.value : "todos";
    return leads.filter(function(l){
      if(st !== "todos" && l.status !== st) return false;
      if(!q) return true;
      return (l.name+" "+l.email+" "+(l.phone||"")+" "+l.activity+" "+(l.utm_campaign||"")+" "+(l.owner||"")).toLowerCase().indexOf(q) >= 0;
    });
  }
  function renderLeadTable(){
    var box = document.getElementById("tabla-leads");
    if(box) box.innerHTML = leadRows(filteredLeads());
  }
  function invoiceTable(rows){
    if(!rows.length) return '<div class="empty">No hay facturas en esta vista.</div>';
    return '<table><thead><tr><th>Número</th><th>Cliente</th><th>Concepto</th><th>Importe</th><th>Vence</th><th>Estado</th></tr></thead><tbody>' +
      rows.map(function(i){
        return '<tr data-inv="'+esc(i.id)+'"><td>'+esc(i.number)+'</td><td>'+esc(i.client_name)+'</td><td>'+esc(i.concept)+'</td><td>'+money(i.amount,i.currency)+'</td><td>'+fmt(i.due_at)+'</td><td><span class="st '+esc(i.status)+'">'+(INV[i.status]||i.status)+'</span></td></tr>';
      }).join("") + '</tbody></table>';
  }
  function renderFacturacion(){
    var b = stats.billing || {};
    document.getElementById("view-facturacion").innerHTML =
      '<div class="kpis">'+kpi(money(b.facturado),"Facturado")+kpi(money(b.cobrado),"Cobrado")+kpi(money(b.pendiente),"Pendiente")+kpi(money(b.vencido),"Vencido")+'</div>' +
      '<div class="panel"><h3>Nueva factura</h3><form class="form-grid" id="f-inv">' +
        '<div><label>Cliente</label><input name="client_name" required></div>' +
        '<div><label>Correo</label><input name="client_email" type="email"></div>' +
        '<div class="full"><label>Concepto</label><input name="concept" placeholder="Constitución, visa, banco, renovación…" required></div>' +
        '<div><label>Importe</label><input name="amount" type="number" min="1" step="0.01" required></div>' +
        '<div><label>Moneda</label><select name="currency"><option>USD</option><option>AED</option><option>EUR</option></select></div>' +
        '<div><label>Vencimiento</label><input name="due" type="date"></div>' +
        '<div><label>Lead relacionado</label><select name="lead_id"><option value="">Sin lead</option>'+leads.map(function(l){ return '<option value="'+esc(l.id)+'">'+esc(l.name)+'</option>'; }).join("")+'</select></div>' +
        '<div class="full"><button class="btn-sm" type="submit">Crear factura</button></div>' +
      '</form></div>' +
      '<div class="panel"><h3>Facturas</h3>'+invoiceTable(invoices)+'</div>';
    document.getElementById("f-inv").onsubmit = async function(e){
      e.preventDefault();
      var f = e.target;
      var due = f.due.value ? new Date(f.due.value+"T12:00:00").getTime() : null;
      await api("/api/invoices", { method:"POST", headers: auth(), body: JSON.stringify({
        client_name: f.client_name.value, client_email: f.client_email.value, concept: f.concept.value,
        amount: Number(f.amount.value), currency: f.currency.value, lead_id: f.lead_id.value, due_at: due, status:"enviada"
      })});
      await load();
    };
  }
  function renderCampanas(){
    var rows = stats.campaignPerf || [];
    document.getElementById("view-campanas").innerHTML =
      '<div class="panel"><h3>Rendimiento por campaña</h3>' +
      (rows.length ? '<table><thead><tr><th>Campaña</th><th>Leads</th><th>Contactados</th><th>Clientes</th><th>Cierre</th></tr></thead><tbody>' +
        rows.map(function(c){ return '<tr><td>'+esc(c.campaign)+'</td><td>'+c.leads+'</td><td>'+c.contactados+'</td><td>'+c.clientes+'</td><td>'+c.cierre+'%</td></tr>'; }).join("") +
        '</tbody></table>' : '<div class="empty">Todavía no hay campañas.</div>') +
      '</div>';
  }
  function renderImportar(){
    document.getElementById("view-importar").innerHTML =
      '<div class="panel"><h3>Subir base vieja o datos externos</h3>' +
      '<p class="help">Subí un CSV o JSON. Columnas útiles: nombre, email, telefono, actividad, estado, notas, campana, pais, fecha. Si el mail ya existe, se omite.</p>' +
      '<div class="tools"><input id="file" type="file" accept=".csv,.json,text/csv,application/json"><button class="btn-sm" type="button" id="btn-import">Importar</button></div>' +
      '<p class="help" id="import-result"></p></div>' +
      '<div class="panel"><h3>Plantilla CSV</h3><p class="help">nombre,email,telefono,actividad,estado,notas,campana,pais<br>Ana Pérez,ana@mail.com,+54911...,comercio,consulta,vino de feria,meta-latam,AR</p></div>';
    document.getElementById("btn-import").onclick = doImport;
  }
  function renderEquipo(){
    document.getElementById("view-equipo").innerHTML =
      '<div class="panel"><h3>Usuarios del equipo</h3>' +
      (users.length ? '<table><thead><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Alta</th></tr></thead><tbody>' +
        users.map(function(u){ return '<tr><td>'+esc(u.name)+'</td><td>'+esc(u.username)+'</td><td>'+esc(u.role)+'</td><td>'+fmt(u.created_at)+'</td></tr>'; }).join("") +
        '</tbody></table>' : '<div class="empty">Todavía no hay usuarios extra.</div>') +
      '</div>' +
      '<div class="panel"><h3>Agregar usuario</h3><form class="form-grid" id="f-user">' +
        '<div><label>Nombre</label><input name="name" required></div>' +
        '<div><label>Usuario</label><input name="username" required></div>' +
        '<div><label>Contraseña</label><input name="password" type="password" minlength="6" required></div>' +
        '<div><label>Rol</label><select name="role"><option value="asesor">Asesor</option><option value="admin">Admin</option></select></div>' +
        '<div class="full"><button class="btn-sm" type="submit">Crear usuario</button></div>' +
      '</form></div>' +
      '<div class="panel"><h3>Actividad reciente</h3>' +
      (events.length ? '<table><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Detalle</th></tr></thead><tbody>' +
        events.map(function(ev){ return '<tr><td>'+fmt(ev.created_at)+'</td><td>'+esc(ev.username||"—")+'</td><td>'+esc(ev.action)+'</td><td>'+esc(ev.detail)+'</td></tr>'; }).join("") +
        '</tbody></table>' : '<div class="empty">Sin movimientos todavía.</div>') + '</div>';
    document.getElementById("f-user").onsubmit = async function(e){
      e.preventDefault();
      var f = e.target;
      try{
        await api("/api/users", { method:"POST", headers: auth(), body: JSON.stringify({
          name: f.name.value, username: f.username.value, password: f.password.value, role: f.role.value
        })});
        await load();
      }catch(err){
        alert(err.message === "forbidden" ? "Solo un admin puede crear usuarios." : "No se pudo crear el usuario.");
      }
    };
  }
  function render(){
    if(tab==="hoy") renderHoy();
    if(tab==="leads") renderLeads();
    if(tab==="facturacion") renderFacturacion();
    if(tab==="campanas") renderCampanas();
    if(tab==="importar") renderImportar();
    if(tab==="equipo") renderEquipo();
  }

  function waLink(phone, text){
    var digits = String(phone||"").replace(/\D/g,"");
    if(!digits) return "";
    return "https://wa.me/" + digits + (text ? "?text=" + encodeURIComponent(text) : "");
  }
  function openLead(id){
    var l = leads.find(function(x){ return x.id === id; });
    if(!l) return;
    var d = document.getElementById("drawer");
    var wa = waLink(l.phone, "Hola " + l.name + ", soy de Dubai Connecting Legal. Recibimos tu consulta sobre " + l.activity + ".");
    d.className = "drawer on";
    d.innerHTML = '<button class="ghost" type="button" id="cerrar-d">Cerrar</button>' +
      '<h2>'+esc(l.name)+'</h2><p class="muted">'+fmt(l.created_at)+' · '+esc(l.country||l.residence_country||"")+'</p>' +
      '<p><a href="mailto:'+esc(l.email)+'">'+esc(l.email)+'</a>'+(l.phone?' · '+esc(l.phone):'')+'</p>' +
      (wa ? '<a class="wa-link" target="_blank" rel="noopener" href="'+wa+'">Abrir WhatsApp</a>' : '<p class="muted">Este lead no tiene teléfono. Pedilo en el próximo contacto.</p>') +
      '<p><b>Actividad:</b> '+esc(l.activity)+'</p>' +
      '<p class="muted">Campaña: '+esc(l.utm_campaign||"—")+' · Origen: '+esc(l.utm_source||"—")+' · Medio: '+esc(l.utm_medium||"—")+'</p>' +
      (l.fbclid ? '<p class="muted">Vino de anuncio de Meta</p>' : '') +
      '<div class="grid2">' +
        '<label>Estado</label><select id="st">'+Object.keys(LABELS).map(function(k){ return '<option value="'+k+'"'+(k===l.status?' selected':'')+'>'+LABELS[k]+'</option>'; }).join("")+'</select>' +
        '<div class="row2"><div><label>Calidad</label><select id="quality">'+Object.keys(QUAL).map(function(k){ return '<option value="'+k+'"'+(k===(l.quality||"")?' selected':'')+'>'+QUAL[k]+'</option>'; }).join("")+'</select></div>' +
        '<div><label>Motivo de pérdida</label><select id="lost">'+Object.keys(LOST).map(function(k){ return '<option value="'+k+'"'+(k===(l.lost_reason||"")?' selected':'')+'>'+LOST[k]+'</option>'; }).join("")+'</select></div></div>' +
        '<label>Teléfono</label><input id="phone" value="'+esc(l.phone||"")+'">' +
        '<div class="row2"><div><label>Residencia</label><input id="residencia" value="'+esc(l.residence_country||"")+'"></div>' +
        '<div><label>Licencia</label><input id="licencia" value="'+esc(l.license_type||"")+'" placeholder="Free zone, mainland…"></div></div>' +
        '<div class="row2"><div><label>Visas</label><input id="visas" type="number" min="0" value="'+(l.visas||0)+'"></div>' +
        '<div><label>Socios</label><input id="socios" type="number" min="0" value="'+(l.partners||0)+'"></div></div>' +
        '<div class="row2"><div><label>Urgencia</label><input id="urgencia" value="'+esc(l.urgency||"")+'" placeholder="Esta semana, este mes…"></div>' +
        '<div><label>Presupuesto</label><input id="presupuesto" value="'+esc(l.budget||"")+'"></div></div>' +
        '<label>Asesor</label><input id="owner" value="'+esc(l.owner||"")+'">' +
        '<label>Próximo paso</label><input id="next" value="'+esc(l.next_step||"")+'">' +
        '<label>Fecha del próximo paso</label><input id="nextat" type="date" value="'+fmtDay(l.next_step_at)+'">' +
        '<label>Notas internas</label><textarea id="notes" rows="5">'+esc(l.notes||"")+'</textarea>' +
        '<button class="btn" type="button" id="save">Guardar ficha</button>' +
        '<button class="ghost" type="button" id="factura">Crear factura de este lead</button>' +
        '<button class="ghost" type="button" id="borrar">Borrar lead</button>' +
      '</div>';
    document.getElementById("cerrar-d").onclick = function(){ d.className = "drawer"; };
    document.getElementById("save").onclick = async function(){
      var nextat = document.getElementById("nextat").value;
      await api("/api/leads/"+encodeURIComponent(l.id), {
        method:"PATCH", headers: auth(),
        body: JSON.stringify({
          status: document.getElementById("st").value,
          quality: document.getElementById("quality").value,
          lost_reason: document.getElementById("lost").value,
          phone: document.getElementById("phone").value,
          residence_country: document.getElementById("residencia").value,
          license_type: document.getElementById("licencia").value,
          visas: document.getElementById("visas").value,
          partners: document.getElementById("socios").value,
          urgency: document.getElementById("urgencia").value,
          budget: document.getElementById("presupuesto").value,
          owner: document.getElementById("owner").value,
          next_step: document.getElementById("next").value,
          next_step_at: nextat ? new Date(nextat+"T12:00:00").getTime() : null,
          notes: document.getElementById("notes").value
        })
      });
      await load();
      openLead(id);
    };
    document.getElementById("factura").onclick = function(){
      d.className = "drawer";
      setTab("facturacion");
      setTimeout(function(){
        var f = document.getElementById("f-inv");
        if(!f) return;
        f.client_name.value = l.name;
        f.client_email.value = l.email;
        f.lead_id.value = l.id;
        f.concept.value = "Constitución de empresa en Dubái";
      }, 50);
    };
    document.getElementById("borrar").onclick = async function(){
      if(!confirm("¿Borrar este lead de la base?")) return;
      await api("/api/leads/"+encodeURIComponent(l.id), { method:"DELETE", headers: auth() });
      d.className = "drawer";
      await load();
    };
  }
  function openInvoice(id){
    var i = invoices.find(function(x){ return x.id === id; });
    if(!i) return;
    var d = document.getElementById("drawer");
    d.className = "drawer on";
    d.innerHTML = '<button class="ghost" type="button" id="cerrar-d">Cerrar</button>' +
      '<h2>'+esc(i.number)+'</h2><p class="muted">'+esc(i.client_name)+' · '+esc(i.client_email||"")+'</p>' +
      '<div class="grid2"><label>Concepto</label><input id="concept" value="'+esc(i.concept)+'">' +
      '<label>Importe</label><input id="amount" type="number" value="'+esc(i.amount)+'">' +
      '<label>Estado</label><select id="st">'+Object.keys(INV).map(function(k){ return '<option value="'+k+'"'+(k===i.status?' selected':'')+'>'+INV[k]+'</option>'; }).join("")+'</select>' +
      '<label>Notas</label><textarea id="notes" rows="4">'+esc(i.notes||"")+'</textarea>' +
      '<button class="btn" type="button" id="save">Guardar factura</button>' +
      '<button class="ghost" type="button" id="borrar">Borrar factura</button></div>';
    document.getElementById("cerrar-d").onclick = function(){ d.className = "drawer"; };
    document.getElementById("save").onclick = async function(){
      await api("/api/invoices/"+encodeURIComponent(i.id), {
        method:"PATCH", headers: auth(),
        body: JSON.stringify({
          concept: document.getElementById("concept").value,
          amount: Number(document.getElementById("amount").value),
          status: document.getElementById("st").value,
          notes: document.getElementById("notes").value
        })
      });
      await load();
      openInvoice(id);
    };
    document.getElementById("borrar").onclick = async function(){
      if(!confirm("¿Borrar esta factura?")) return;
      await api("/api/invoices/"+encodeURIComponent(i.id), { method:"DELETE", headers: auth() });
      d.className = "drawer";
      await load();
    };
  }

  function parseCsv(text){
    var lines = text.replace(/\r/g,"").split("\n").filter(function(l){ return l.trim(); });
    if(!lines.length) return [];
    var sep = lines[0].indexOf(";") >= 0 ? ";" : ",";
    var headers = lines[0].split(sep).map(function(h){ return h.trim().toLowerCase().replace(/^"|"$/g,""); });
    return lines.slice(1).map(function(line){
      var cols = line.split(sep).map(function(c){ return c.trim().replace(/^"|"$/g,""); });
      var row = {};
      headers.forEach(function(h,i){ row[h] = cols[i] || ""; });
      return row;
    });
  }
  async function doImport(){
    var file = document.getElementById("file").files[0];
    var out = document.getElementById("import-result");
    if(!file){ out.textContent = "Elegí un archivo CSV o JSON."; return; }
    var text = await file.text();
    var rows = [];
    try{
      rows = file.name.toLowerCase().endsWith(".json") ? JSON.parse(text) : parseCsv(text);
      if(rows.leads) rows = rows.leads;
    }catch(e){
      out.textContent = "No pude leer el archivo.";
      return;
    }
    var res = await api("/api/import", { method:"POST", headers: auth(), body: JSON.stringify({ rows: rows, skip_duplicates: true }) });
    out.textContent = "Importados: " + res.created + " · Omitidos: " + res.skipped;
    await load();
  }
  function exportCsv(){
    var rows = [["fecha","nombre","email","telefono","actividad","estado","campaña","origen","pais","notas"]].concat(
      filteredLeads().map(function(l){
        return [new Date(l.created_at).toISOString(), l.name, l.email, l.phone||"", l.activity, l.status, l.utm_campaign||"", l.utm_source||"", l.country||"", (l.notes||"").replace(/\n/g," ")];
      })
    );
    download("leads-dubai-connecting.csv", rows.map(function(r){ return r.map(function(c){ return '"'+String(c).replace(/"/g,'""')+'"'; }).join(","); }).join("\n"), "text/csv");
  }
  function download(name, content, type){
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], {type:type}));
    a.download = name;
    a.click();
  }

  async function load(){
    stats = await api("/api/stats", { headers: auth() });
    hoy = await api("/api/hoy", { headers: auth() });
    leads = (await api("/api/leads", { headers: auth() })).leads || [];
    invoices = (await api("/api/invoices", { headers: auth() })).invoices || [];
    users = (await api("/api/users", { headers: auth() })).users || [];
    events = (await api("/api/events", { headers: auth() })).events || [];
    render();
  }
  function startPoll(){
    clearInterval(pollTimer);
    if(!localStorage.getItem(SEEN_KEY)) localStorage.setItem(SEEN_KEY, String(Date.now()));
    pollTimer = setInterval(async function(){
      if(!token()) return;
      try{
        var since = Number(localStorage.getItem(SEEN_KEY) || Date.now());
        var data = await api("/api/alerts?since=" + since, { headers: auth() });
        if(data.leads && data.leads.length){
          toast("Nuevo lead: " + data.leads[0].name + (data.leads.length>1 ? " y " + (data.leads.length-1) + " más" : ""));
          if(window.Notification && Notification.permission === "granted"){
            new Notification("Nuevo lead · Dubai Connecting", { body: data.leads[0].name + " · " + data.leads[0].activity });
          }
          localStorage.setItem(SEEN_KEY, String(data.now || Date.now()));
          await load();
        }
      }catch(e){}
    }, 20000);
  }

  document.getElementById("f-login").addEventListener("submit", async function(e){
    e.preventDefault();
    document.getElementById("login-err").style.display = "none";
    try{
      var data = await fetchRetry("/api/login", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ user: document.getElementById("user").value.trim(), password: document.getElementById("pass").value })
      }).then(function(r){ return r.json().then(function(d){ return {ok:r.ok, status:r.status, d:d}; }); });
      if(!data.ok){
        document.getElementById("login-err").textContent = data.d && data.d.error === "locked"
          ? "Demasiados intentos. Esperá 15 minutos."
          : (data.status === 401 ? "Usuario o contraseña incorrectos." : "El servidor del panel no respondió. Esperá unos segundos y probá de nuevo.");
        document.getElementById("login-err").style.display="block";
        return;
      }
      setToken(data.d.token);
      localStorage.setItem(USER_KEY, data.d.name || data.d.user);
      showApp();
      if(window.Notification && Notification.permission === "default") Notification.requestPermission();
      await load();
    }catch(err){
      showLogin();
      document.getElementById("login-err").textContent = "El servidor del panel no respondió. Esperá unos segundos y probá de nuevo.";
      document.getElementById("login-err").style.display="block";
    }
  });

  document.getElementById("nav").onclick = function(e){
    var b = e.target.closest("button[data-tab]");
    if(b) setTab(b.getAttribute("data-tab"));
  };
  document.getElementById("salir").onclick = function(){ setToken(""); showLogin(); };
  document.getElementById("btn-backup").onclick = async function(){
    var data = await api("/api/backup", { headers: auth() });
    download("backup-crm-dubai-connecting.json", JSON.stringify(data, null, 2), "application/json");
  };
  document.getElementById("btn-nuevo").onclick = async function(){
    var name = prompt("Nombre del lead");
    if(!name) return;
    var email = prompt("Correo");
    if(!email) return;
    var phone = prompt("Teléfono / WhatsApp") || "";
    var activity = prompt("Actividad") || "consulta";
    await api("/api/leads/manual", { method:"POST", headers: auth(), body: JSON.stringify({ name:name, email:email, phone:phone, activity:activity }) });
    await load();
    setTab("leads");
  };
  document.addEventListener("click", function(e){
    var tr = e.target.closest("tr[data-id]");
    if(tr) openLead(tr.getAttribute("data-id"));
    var inv = e.target.closest("tr[data-inv]");
    if(inv) openInvoice(inv.getAttribute("data-inv"));
  });
  ["click","keydown","mousemove"].forEach(function(ev){
    document.addEventListener(ev, function(){ if(token()) bumpIdle(); }, {passive:true});
  });

  if(token()){
    showApp();
    load().catch(function(){
      showLogin();
      document.getElementById("login-err").textContent = "La sesión venció o el panel se estaba actualizando. Entrá de nuevo.";
      document.getElementById("login-err").style.display = "block";
    });
  }
})();
