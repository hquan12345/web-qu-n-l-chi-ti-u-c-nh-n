const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(
  process.env.DB_PATH || path.join(__dirname, 'fintrack.db')
);

db.exec(fs.readFileSync(
  path.join(__dirname, 'schema.sql'), 'utf8'
));

const q = (s, ...a) => db.prepare(s).all(...a);
const one = (s, ...a) => db.prepare(s).get(...a);
const run = (s, ...a) => db.prepare(s).run(...a);

function column(table, name, definition) {
  if (!q(`PRAGMA table_info(${table})`).some(c => c.name === name)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
}

column('users', 'role', "TEXT NOT NULL DEFAULT 'user'");
column('users', 'active', 'INTEGER NOT NULL DEFAULT 1');
column('users', 'avatar', "TEXT NOT NULL DEFAULT ''");
column('transactions', 'wallet_id', 'INTEGER REFERENCES wallets(id)');

function defaultWallets(u) {
  for (const [n, k, c] of [
    ['Tiền mặt', 'cash', '#0d9488'],
    ['Ngân hàng', 'bank', '#6657de'],
    ['Ví điện tử', 'ewallet', '#e49b45']
  ]) {
    run('INSERT INTO wallets(user_id,name,kind,opening,color) VALUES(?,?,?,?,?)',
      u, n, k, 0, c);
  }
}

const hash = (p, s = crypto.randomBytes(16).toString('hex')) =>
  s + ':' + crypto.scryptSync(p, s, 64).toString('hex');

const verify = (p, h) => {
  const [s] = h.split(':');
  return crypto.timingSafeEqual(
    Buffer.from(hash(p, s)), Buffer.from(h)
  );
};

const cats = [
  ['Lương', 'income', '#10a782'],
  ['Thu nhập thêm', 'income', '#4e83ec'],
  ['Ăn uống', 'expense', '#f29a50'],
  ['Di chuyển', 'expense', '#4e83ec'],
  ['Mua sắm', 'expense', '#a786ed'],
  ['Hóa đơn', 'expense', '#ef6575'],
  ['Giải trí', 'expense', '#35b6aa'],
  ['Học tập', 'expense', '#e8b742'],
  ['Khác', 'expense', '#8595aa']
];

function initUser(name, email, password) {
  let id = Number(run(
    'INSERT INTO users(name,email,password) VALUES(?,?,?)',
    name, email, hash(password)
  ).lastInsertRowid);

  for (const c of cats) {
    run('INSERT INTO categories(user_id,name,type,color) VALUES(?,?,?,?)',
      id, ...c);
  }
  defaultWallets(id);
  return id;
}

const month = (offset = 0) => {
  let d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
};

if (!one('SELECT id FROM users WHERE email=?', 'demo@fintrack.vn')) {
  const id = initUser(
    'Nguyễn Minh Anh', 'demo@fintrack.vn', 'Demo123456'
  );

  const cm = Object.fromEntries(
    q('SELECT * FROM categories WHERE user_id=?', id)
      .map(c => [c.name, c.id])
  );

  const entries = [
    ['Lương',12000000,1,'Lương tháng','Chuyển khoản'],
    ['Thu nhập thêm',1500000,5,'Thiết kế freelance','Chuyển khoản'],
    ['Ăn uống',185000,2,'Ăn trưa cùng bạn','Tiền mặt'],
    ['Di chuyển',450000,3,'Đổ xăng và gửi xe','Tiền mặt'],
    ['Hóa đơn',3200000,1,'Tiền thuê nhà','Chuyển khoản'],
    ['Mua sắm',890000,4,'Mua giày','Thẻ'],
    ['Ăn uống',420000,6,'Đi siêu thị','Thẻ'],
    ['Giải trí',250000,7,'Xem phim cuối tuần','Thẻ'],
    ['Học tập',650000,8,'Khóa học trực tuyến','Chuyển khoản'],
    ['Ăn uống',320000,9,'Cà phê và ăn tối','Tiền mặt'],
    ['Hóa đơn',580000,10,'Điện, nước, internet','Chuyển khoản'],
    ['Di chuyển',180000,11,'Xe công nghệ','Ví điện tử']
  ];

  for (let i = -5; i <= 0; i++) {
    for (let j = 0; j < entries.length; j++) {
      let [c,a,d,n,m] = entries[j];

      if (i === 0 && d > new Date().getDate()) continue;

      let v = i === 0 ? a :
        Math.round(a*(1+((j*7+i*3)%9)/35)/1000)*1000;

      run(
        'INSERT INTO transactions(user_id,category_id,amount,date,note,method) VALUES(?,?,?,?,?,?)',
        id, cm[c], v, month(i)+'-'+String(d).padStart(2,'0'), n, m
      );
    }

    for (const [c,a] of [
      ['Ăn uống',2500000],
      ['Di chuyển',1000000],
      ['Mua sắm',800000],
      ['Hóa đơn',4500000],
      ['Giải trí',700000],
      ['Học tập',1000000]
    ]) {
      run(
        'INSERT INTO budgets(user_id,category_id,month,amount) VALUES(?,?,?,?)',
        id, cm[c], month(i), a
      );
    }
  }
}

const demoUser = one(
  'SELECT id FROM users WHERE email=?', 'demo@fintrack.vn'
);

db.exec('CREATE TABLE IF NOT EXISTS app_meta(key TEXT PRIMARY KEY)');

if (!one("SELECT key FROM app_meta WHERE key='goals_demo'")) {
  for (const [n,t,v,c] of [
    ['Quỹ dự phòng',30000000,12500000,'#6657de'],
    ['Du lịch hè',8000000,3200000,'#0d9488'],
    ['Laptop học tập',18000000,8500000,'#e49b45']
  ]) {
    run(
      'INSERT INTO goals(user_id,name,target,saved,deadline,color) VALUES(?,?,?,?,?,?)',
      demoUser.id,n,t,v,month(6)+'-01',c
    );
  }
  run("INSERT INTO app_meta VALUES('goals_demo')");
}

if (!one("SELECT key FROM app_meta WHERE key='v3_seed'")) {
  db.exec('BEGIN');

  try {
    for (const {id} of q('SELECT id FROM users')) {
      if (!one('SELECT id FROM wallets WHERE user_id=?',id)) {
        defaultWallets(id);
      }

      for (const [method,kind] of [
        ['Tiền mặt','cash'],
        ['Chuyển khoản','bank'],
        ['Thẻ','bank'],
        ['Ví điện tử','ewallet']
      ]) {
        run(
          'UPDATE transactions SET wallet_id=(SELECT id FROM wallets WHERE user_id=? AND kind=? ORDER BY id LIMIT 1) WHERE user_id=? AND method=? AND wallet_id IS NULL',
          id,kind,id,method
        );
      }
    }

    let u = demoUser.id;

    for (const [kind,opening] of [
      ['cash',10000000],
      ['bank',8000000],
      ['ewallet',2500000]
    ]) {
      run('UPDATE wallets SET opening=? WHERE user_id=? AND kind=?',
        opening,u,kind);
    }

    let c = one(
      "SELECT id FROM categories WHERE user_id=? AND name='Hóa đơn'",u
    ).id;

    let w = one(
      "SELECT id FROM wallets WHERE user_id=? AND kind='bank'",u
    ).id;

    for (const [kind,amount,day,note] of [
      ['cash',500000,1,'Rút tiền mặt'],
      ['ewallet',250000,1,'Nạp ví điện tử']
    ]) {
      let target = one(
        'SELECT id FROM wallets WHERE user_id=? AND kind=?',u,kind
      ).id;

      run(
        'INSERT INTO transfers(user_id,from_id,to_id,amount,date,note) VALUES(?,?,?,?,?,?)',
        u,w,target,amount,month()+'-0'+day,note
      );
    }

    for (const [name,a,day] of [
      ['Tiền Internet',250000,15],
      ['Tiền điện nước',580000,20],
      ['Tiền thuê nhà',3200000,25]
    ]) {
      run(
        'INSERT INTO bills(user_id,name,category_id,wallet_id,amount,next_date,frequency,anchor) VALUES(?,?,?,?,?,?,?,?)',
        u,name,c,w,a,month()+'-'+day,'monthly',day
      );
    }

    let admin = one(
      'SELECT id FROM users WHERE email=?','admin@fintrack.vn'
    );

    if (!admin) {
      let id = initUser(
        'Quản trị hệ thống',
        'admin@fintrack.vn',
        process.env.ADMIN_PASSWORD || 'Admin123456!'
      );
      run("UPDATE users SET role='admin' WHERE id=?",id);
    }

    run("INSERT INTO app_meta VALUES('v3_seed')");
    db.exec('COMMIT');
  } catch(e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const fail = (msg,status=400) => {
  throw Object.assign(new Error(msg),{status});
};

const str = (v,max=100) =>
  typeof v==='string' && v.trim().length<=max ? v.trim() : '';

const positive = v =>
  Number.isSafeInteger(Number(v)) &&
  Number(v)>0 && Number(v)<=1e12;

const validMonth = v =>
  /^\d{4}-(0[1-9]|1[0-2])$/.test(v||'');

const validDate = v =>
  /^\d{4}-\d{2}-\d{2}$/.test(v||'') &&
  !isNaN(Date.parse(v)) &&
  new Date(v).toISOString().slice(0,10)===v;

const methods = ['Tiền mặt','Chuyển khoản','Thẻ','Ví điện tử'];

function session(res,id) {
  let token = crypto.randomBytes(32).toString('hex');
  run('DELETE FROM sessions WHERE expires<?',Date.now());
  run('INSERT INTO sessions VALUES(?,?,?)',
    token,id,Date.now()+86400000*7);
  res.setHeader('Set-Cookie',
    `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800`);
}

function json(res,data,status=200) {
  res.writeHead(status,{
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store'
  });
  res.end(JSON.stringify(data));
}

async function body(req) {
  let s='';
  for await(const b of req) {
    s+=b;
    if(s.length>5000000) fail('Dữ liệu quá lớn',413);
  }
  try { return JSON.parse(s||'{}'); }
  catch { fail('Dữ liệu không hợp lệ'); }
}

function ownedCategory(id,u) {
  let c=one('SELECT * FROM categories WHERE id=? AND user_id=?',Number(id),u);
  if(!c) fail('Danh mục không hợp lệ');
  return c;
}

function txInput(b,u) {
  let c=ownedCategory(b.category_id,u);

  if(!positive(b.amount)||!validDate(b.date)||
     !methods.includes(b.method)||typeof b.note!=='string'||
     b.note.length>200) {
    fail('Kiểm tra số tiền, ngày, phương thức và ghi chú');
  }

  let w=b.wallet_id ? ownedWallet(b.wallet_id,u) :
    one('SELECT * FROM wallets WHERE user_id=? AND kind=? ORDER BY id LIMIT 1',
      u,methodKind(b.method)) ||
    one('SELECT * FROM wallets WHERE user_id=? ORDER BY id LIMIT 1',u);

  if(!w) fail('Hãy tạo ví trước khi ghi giao dịch');

  return [c.id,Number(b.amount),b.date,b.note.trim(),b.method,w.id];
}

const methodKind = m =>
  m==='Tiền mặt'?'cash':m==='Ví điện tử'?'ewallet':'bank';

const walletMethod = k =>
  k==='cash'?'Tiền mặt':k==='ewallet'?'Ví điện tử':'Chuyển khoản';

const colorOk = v => /^#[0-9a-f]{6}$/i.test(v||'');

const signed = v =>
  Number.isSafeInteger(Number(v)) && Math.abs(Number(v))<=1e12;

function ownedWallet(id,u) {
  let w=one('SELECT * FROM wallets WHERE id=? AND user_id=?',Number(id),u);
  if(!w) fail('Ví không hợp lệ');
  return w;
}

function audit(u,a) {
  run('INSERT INTO audit(user_id,action,created) VALUES(?,?,?)',
    u,a,new Date().toISOString());
}

function atomic(fn) {
  db.exec('BEGIN');
  try {
    let r=fn();
    db.exec('COMMIT');
    return r;
  } catch(e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function wallets(u) {
  return q(`
    SELECT w.*,opening+
    COALESCE((SELECT SUM(
      CASE WHEN c.type='income' THEN t.amount ELSE -t.amount END
    ) FROM transactions t JOIN categories c ON c.id=t.category_id
    WHERE t.wallet_id=w.id AND t.user_id=w.user_id),0)
    +COALESCE((SELECT SUM(amount) FROM transfers
      WHERE to_id=w.id AND user_id=w.user_id),0)
    -COALESCE((SELECT SUM(amount) FROM transfers
      WHERE from_id=w.id AND user_id=w.user_id),0)
    AS balance FROM wallets w WHERE user_id=? ORDER BY id
  `,u);
}

function userData(u) {
  return {
    categories:q('SELECT * FROM categories WHERE user_id=? ORDER BY type DESC,id',u),
    transactions:q('SELECT t.*,c.name AS category,c.type,c.color,w.name AS wallet FROM transactions t JOIN categories c ON c.id=t.category_id LEFT JOIN wallets w ON w.id=t.wallet_id WHERE t.user_id=? ORDER BY date DESC,t.id DESC',u),
    budgets:q('SELECT b.*,c.name AS category,c.color FROM budgets b JOIN categories c ON c.id=b.category_id WHERE b.user_id=?',u),
    goals:q('SELECT * FROM goals WHERE user_id=? ORDER BY id DESC',u),
    wallets:wallets(u),
    transfers:q('SELECT t.*,f.name AS from_name,w.name AS to_name FROM transfers t JOIN wallets f ON f.id=t.from_id JOIN wallets w ON w.id=t.to_id WHERE t.user_id=? ORDER BY date DESC,t.id DESC',u),
    bills:q('SELECT b.*,c.name AS category,w.name AS wallet FROM bills b JOIN categories c ON c.id=b.category_id JOIN wallets w ON w.id=b.wallet_id WHERE b.user_id=? ORDER BY next_date',u),
    payments:q('SELECT * FROM bill_payments WHERE user_id=? ORDER BY paid_date DESC,id DESC',u)
  };
}

function nextDue(date,freq,anchor) {
  let [y,m]=date.split('-').map(Number);
  let d=new Date(Date.UTC(y,m-1+(freq==='yearly'?12:1),1));
  let days=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
  d.setUTCDate(Math.min(anchor,days));
  return d.toISOString().slice(0,10);
}

function walletInput(b) {
  let name=str(b.name,60);
  if(!name||!['cash','bank','ewallet'].includes(b.kind)||
     !signed(b.opening)||!colorOk(b.color)) fail('Thông tin ví không hợp lệ');
  return [name,b.kind,Number(b.opening),b.color];
}

function billInput(b,u) {
  let name=str(b.name,80),
      c=ownedCategory(b.category_id,u),
      w=ownedWallet(b.wallet_id,u);

  if(!name||c.type!=='expense'||!positive(b.amount)||
     !validDate(b.next_date)||
     !['once','monthly','yearly'].includes(b.frequency)) {
    fail('Thông tin hóa đơn không hợp lệ');
  }
  return [name,c.id,w.id,Number(b.amount),b.next_date,
    b.frequency,Number(b.next_date.slice(-2))];
}

function backup(u) {
  let d=userData(u);
  return {
    format:'fintrack-3',
    created:new Date().toISOString(),
    categories:d.categories,
    transactions:d.transactions,
    budgets:d.budgets,
    goals:d.goals,
    wallets:d.wallets,
    transfers:d.transfers,
    bills:d.bills,
    payments:d.payments
  };
}

function restore(b,u) {
  if(b.format!=='fintrack-3') fail('Sai định dạng sao lưu');

  let tables=[
    'categories','wallets','transactions','budgets',
    'goals','transfers','bills','payments'
  ];

  for(const t of tables) {
    if(!Array.isArray(b[t])||b[t].length>10000||
      b[t].some(x=>!x||!Number.isSafeInteger(x.id)||x.id<=0)||
      new Set(b[t].map(x=>x.id)).size!==b[t].length) {
      fail('Dữ liệu sao lưu không hợp lệ: '+t);
    }
  }

  let maps={};
  const remap=(t,id)=>{
    let v=maps[t]?.get(id);
    if(!v) fail('Liên kết sao lưu không hợp lệ: '+t);
    return v;
  };

  atomic(()=>{
    for(const t of [
      'bill_payments','bills','transfers','transactions',
      'budgets','goals','wallets','categories'
    ]) run(`DELETE FROM ${t} WHERE user_id=?`,u);

    for(const t of tables) {
      maps[t]=new Map();

      for(const x of b[t]) {
        let r;

        switch(t) {
          case 'categories':
            if(!str(x.name,50)||!['income','expense'].includes(x.type)||
               !colorOk(x.color)) fail('Danh mục không hợp lệ');
            r=run('INSERT INTO categories(user_id,name,type,color) VALUES(?,?,?,?)',
              u,x.name,x.type,x.color);
            break;

          case 'wallets':
            r=run('INSERT INTO wallets(user_id,name,kind,opening,color) VALUES(?,?,?,?,?)',
              u,...walletInput(x));
            break;

          case 'transactions':
            r=run('INSERT INTO transactions(user_id,category_id,amount,date,note,method,wallet_id) VALUES(?,?,?,?,?,?,?)',
              u,...txInput({
                ...x,
                category_id:remap('categories',x.category_id),
                wallet_id:remap('wallets',x.wallet_id)
              },u));
            break;

          case 'budgets': {
            let c=ownedCategory(remap('categories',x.category_id),u);
            if(c.type!=='expense'||!validMonth(x.month)||
               !positive(x.amount)) fail('Ngân sách không hợp lệ');

            r=run('INSERT INTO budgets(user_id,category_id,month,amount) VALUES(?,?,?,?)',
              u,c.id,x.month,Number(x.amount));
            break;
          }

          case 'goals':
            if(!str(x.name,80)||!positive(x.target)||!signed(x.saved)||
               x.saved<0||!validDate(x.deadline)||!colorOk(x.color)) {
              fail('Mục tiêu không hợp lệ');
            }
            r=run('INSERT INTO goals(user_id,name,target,saved,deadline,color) VALUES(?,?,?,?,?,?)',
              u,x.name,Number(x.target),Number(x.saved),x.deadline,x.color);
            break;

          case 'transfers': {
            let f=remap('wallets',x.from_id),
                t=remap('wallets',x.to_id);

            if(f===t||!positive(x.amount)||!validDate(x.date)||
               typeof x.note!=='string'||x.note.length>200) {
              fail('Chuyển ví không hợp lệ');
            }

            r=run('INSERT INTO transfers(user_id,from_id,to_id,amount,date,note) VALUES(?,?,?,?,?,?)',
              u,f,t,Number(x.amount),x.date,x.note);
            break;
          }

          case 'bills': {
            let v=billInput({
              ...x,
              category_id:remap('categories',x.category_id),
              wallet_id:remap('wallets',x.wallet_id)
            },u);

            if(![0,1].includes(x.active)||!Number.isInteger(x.anchor)||
               x.anchor<1||x.anchor>31) fail('Hóa đơn không hợp lệ');

            v[6]=x.anchor;
            r=run('INSERT INTO bills(user_id,name,category_id,wallet_id,amount,next_date,frequency,anchor,active) VALUES(?,?,?,?,?,?,?,?,?)',
              u,...v,x.active);
            break;
          }

          case 'payments': {
            let tid=remap('transactions',x.transaction_id);
            let tx=one('SELECT t.*,c.type FROM transactions t JOIN categories c ON c.id=t.category_id WHERE t.id=?',tid);

            if(!str(x.name,80)||!validDate(x.due_date)||!validDate(x.paid_date)||
               !positive(x.amount)||tx.amount!==Number(x.amount)||
               tx.date!==x.paid_date||tx.type!=='expense') {
              fail('Lịch sử hóa đơn không hợp lệ');
            }

            r=run('INSERT INTO bill_payments(user_id,bill_id,transaction_id,name,due_date,paid_date,amount) VALUES(?,?,?,?,?,?,?)',
              u,x.bill_id==null?null:remap('bills',x.bill_id),tid,
              x.name,x.due_date,x.paid_date,Number(x.amount));
            break;
          }
        }
        maps[t].set(x.id,Number(r.lastInsertRowid));
      }
    }
  });
}

async function extraRoutes(req,res,p,m,user) {
  let u=user.id;
  let send=(v={ok:true},status=200)=>{
    json(res,v,status);
    return true;
  };
  let match;

  if(p==='/api/profile'&&m==='PUT') {
    let b=await body(req),name=str(b.name,100),avatar=b.avatar??user.avatar;

    if(!name||typeof avatar!=='string'||avatar.length>450000||
       (avatar&&!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar))) {
      fail('Tên hoặc ảnh không hợp lệ');
    }
    run('UPDATE users SET name=?,avatar=? WHERE id=?',name,avatar,u);
    audit(u,'profile update');
    return send();
  }

  if(p==='/api/password'&&m==='PUT') {
    let b=await body(req);
    let old=one('SELECT password FROM users WHERE id=?',u);

    if(typeof b.current!=='string'||b.current.length>128||
       !verify(b.current,old.password)) fail('Mật khẩu hiện tại không đúng');

    if(typeof b.password!=='string'||b.password.length<8||
       b.password.length>128) fail('Mật khẩu mới từ 8 đến 128 ký tự');

    atomic(()=>{
      run('UPDATE users SET password=? WHERE id=?',hash(b.password),u);
      run('DELETE FROM sessions WHERE user_id=?',u);
    });
    session(res,u);
    audit(u,'password change');
    return send();
  }

  if(p==='/api/backup'&&m==='GET') return send(backup(u));

  if(p==='/api/restore'&&m==='POST') {
    let b=await body(req);
    if(b.confirm!=='REPLACE') fail('Thiếu xác nhận thay thế');
    restore(b.backup||{},u);
    audit(u,'restore');
    return send();
  }

  if(p.startsWith('/api/admin/')) {
    if(user.role!=='admin') fail('Không có quyền quản trị',403);

    if(p==='/api/admin/overview'&&m==='GET') {
      return send({
        users:q('SELECT id,name,email,role,active FROM users ORDER BY id DESC'),
        counts:one('SELECT (SELECT COUNT(*) FROM users) users,(SELECT COUNT(*) FROM users WHERE active=1) active,(SELECT COUNT(*) FROM transactions) transactions,(SELECT COUNT(*) FROM wallets) wallets'),
        logs:q('SELECT a.id,a.action,a.created,u.email FROM audit a LEFT JOIN users u ON a.user_id=u.id ORDER BY a.id DESC LIMIT 100')
      });
    }

    if((match=p.match(/^\/api\/admin\/users\/(\d+)$/))&&m==='PUT') {
      let id=+match[1],b=await body(req);
      if(id===u) fail('Không thể tự thay đổi quyền hoặc khóa mình');

      if(!one('SELECT id FROM users WHERE id=?',id)) {
        fail('Không tìm thấy tài khoản',404);
      }

      if(!['user','admin'].includes(b.role)||
         ![0,1].includes(Number(b.active))) {
        fail('Quyền hoặc trạng thái không hợp lệ');
      }

      atomic(()=>{
        run('UPDATE users SET role=?,active=? WHERE id=?',
          b.role,Number(b.active),id);
        run('DELETE FROM sessions WHERE user_id=?',id);
        audit(u,'admin update user '+id);
      });
      return send();
    }
    fail('Không tìm thấy đường dẫn',404);
  }

  if(p==='/api/wallets'&&m==='POST') {
    run('INSERT INTO wallets(user_id,name,kind,opening,color) VALUES(?,?,?,?,?)',
      u,...walletInput(await body(req)));
    audit(u,'wallet create');
    return send({},201);
  }

  if((match=p.match(/^\/api\/wallets\/(\d+)$/))&&['PUT','DELETE'].includes(m)) {
    let id=ownedWallet(match[1],u).id;

    if(m==='DELETE') {
      if(one('SELECT id FROM transactions WHERE wallet_id=?',id)||
         one('SELECT id FROM transfers WHERE from_id=? OR to_id=?',id,id)||
         one('SELECT id FROM bills WHERE wallet_id=?',id)) {
        fail('Ví đang có giao dịch hoặc hóa đơn');
      }
      run('DELETE FROM wallets WHERE id=? AND user_id=?',id,u);
    } else {
      run('UPDATE wallets SET name=?,kind=?,opening=?,color=? WHERE id=? AND user_id=?',
        ...walletInput(await body(req)),id,u);
    }
    audit(u,'wallet '+m);
    return send();
  }

  if(p==='/api/transfers'&&m==='POST') {
    let b=await body(req),
      f=ownedWallet(b.from_id,u),
      t=ownedWallet(b.to_id,u);

    if(f.id===t.id||!positive(b.amount)||!validDate(b.date)||
       typeof b.note!=='string'||b.note.length>200) {
      fail('Thông tin chuyển tiền không hợp lệ');
    }

    if(wallets(u).find(w=>w.id===f.id).balance<Number(b.amount)) {
      fail('Ví nguồn không đủ số dư');
    }

    run('INSERT INTO transfers(user_id,from_id,to_id,amount,date,note) VALUES(?,?,?,?,?,?)',
      u,f.id,t.id,Number(b.amount),b.date,b.note);

    audit(u,'transfer create');
    return send({},201);
  }

  if((match=p.match(/^\/api\/transfers\/(\d+)$/))&&m==='DELETE') {
    if(!run('DELETE FROM transfers WHERE id=? AND user_id=?',+match[1],u).changes) {
      fail('Không tìm thấy giao dịch chuyển ví',404);
    }
    audit(u,'transfer delete');
    return send();
  }

  if(p==='/api/bills'&&m==='POST') {
    run('INSERT INTO bills(user_id,name,category_id,wallet_id,amount,next_date,frequency,anchor) VALUES(?,?,?,?,?,?,?,?)',
      u,...billInput(await body(req),u));
    audit(u,'bill create');
    return send({},201);
  }

  if((match=p.match(/^\/api\/bills\/(\d+)(?:\/(pay|undo|toggle))?$/))) {
    let id=+match[1];
    let b=one('SELECT * FROM bills WHERE id=? AND user_id=?',id,u);
    let action=match[2];

    if(!b) fail('Không tìm thấy hóa đơn',404);

    if(!action&&m==='PUT') {
      let v=billInput(await body(req),u);
      if(v[4]===b.next_date) v[6]=b.anchor;

      run('UPDATE bills SET name=?,category_id=?,wallet_id=?,amount=?,next_date=?,frequency=?,anchor=? WHERE id=? AND user_id=?',
        ...v,id,u);

    } else if(!action&&m==='DELETE') {
      if(one('SELECT id FROM bill_payments WHERE bill_id=?',id)) {
        fail('Hóa đơn đã có lịch sử; hãy tạm dừng hoặc hoàn tác kỳ trước');
      }
      run('DELETE FROM bills WHERE id=? AND user_id=?',id,u);

    } else if(action==='toggle'&&m==='POST') {
      if(!b.active&&b.frequency==='once'&&
         one('SELECT id FROM bill_payments WHERE bill_id=?',id)) {
        fail('Hóa đơn một lần đã thanh toán');
      }
      run('UPDATE bills SET active=1-active WHERE id=?',id);

    } else if(action==='pay'&&m==='POST') {
      let v=await body(req);
      b=one('SELECT * FROM bills WHERE id=? AND user_id=?',id,u);

      if(!b||!b.active||!validDate(v.date)||v.due_date!==b.next_date) {
        fail('Kỳ hóa đơn đã thay đổi hoặc không hoạt động');
      }

      atomic(()=>{
        let w=ownedWallet(b.wallet_id,u);

        let tx=Number(run(
          'INSERT INTO transactions(user_id,category_id,amount,date,note,method,wallet_id) VALUES(?,?,?,?,?,?,?)',
          u,b.category_id,b.amount,v.date,('Hóa đơn: '+b.name).slice(0,200),
          walletMethod(w.kind),w.id
        ).lastInsertRowid);

        run('INSERT INTO bill_payments(user_id,bill_id,transaction_id,name,due_date,paid_date,amount) VALUES(?,?,?,?,?,?,?)',
          u,id,tx,b.name,b.next_date,v.date,b.amount);

        if(b.frequency==='once') {
          run('UPDATE bills SET active=0 WHERE id=?',id);
        } else {
          run('UPDATE bills SET next_date=? WHERE id=?',
            nextDue(b.next_date,b.frequency,b.anchor),id);
        }
      });

    } else if(action==='undo'&&m==='POST') {
      let last=one('SELECT * FROM bill_payments WHERE bill_id=? AND user_id=? ORDER BY id DESC LIMIT 1',id,u);

      if(!last) fail('Chưa có kỳ thanh toán');

      if((b.frequency==='once'&&b.next_date!==last.due_date)||
         (b.frequency!=='once'&&b.next_date!==nextDue(last.due_date,b.frequency,b.anchor))) {
        fail('Kỳ thanh toán đã được chỉnh sửa; không thể hoàn tác tự động');
      }

      atomic(()=>{
        run('DELETE FROM bill_payments WHERE id=?',last.id);
        run('DELETE FROM transactions WHERE id=?',last.transaction_id);
        run('UPDATE bills SET next_date=?,active=1 WHERE id=?',last.due_date,id);
      });
    } else {
      fail('Không tìm thấy đường dẫn',404);
    }

    audit(u,'bill '+(action||m));
    return send();
  }

  return false;
}

const server=http.createServer(async(req,res)=>{
  try {
    let url=new URL(req.url,'http://localhost');
    let p=url.pathname,m=req.method;

    if(!p.startsWith('/api/')) {
      let files={
        '/':'index.html',
        '/app.js':'app.js',
        '/style.css':'style.css'
      };
      let f=files[p];

      if(!f) return res.writeHead(404).end();

      res.writeHead(200,{
        'Content-Type':f.endsWith('.js')?
          'text/javascript; charset=utf-8':
          f.endsWith('.css')?
          'text/css; charset=utf-8':'text/html; charset=utf-8',
        'X-Content-Type-Options':'nosniff'
      });

      return res.end(fs.readFileSync(path.join(__dirname,'public',f)));
    }

    let token=(req.headers.cookie||'')
      .match(/(?:^|;\s*)session=([a-f0-9]{64})/)?.[1];

    let user=token&&one(
      'SELECT users.id,name,email,role,avatar,active FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>? AND users.active=1',
      token,Date.now()
    );

    if(p==='/api/login'&&m==='POST') {
      let b=await body(req);
      let u=one('SELECT * FROM users WHERE email=?',
        str(b.email,150).toLowerCase());

      if(!u||typeof b.password!=='string'||
         b.password.length>128||!verify(b.password,u.password)) {
        fail('Email hoặc mật khẩu không đúng',401);
      }

      if(!u.active) fail('Tài khoản đã bị khóa',403);

      session(res,u.id);
      audit(u.id,'login');
      return json(res,{name:u.name,email:u.email,role:u.role});
    }

    if(p==='/api/register'&&m==='POST') {
      let b=await body(req);
      let name=str(b.name),email=str(b.email,150).toLowerCase();

      if(!name||!/^\S+@\S+\.\S+$/.test(email)||
         typeof b.password!=='string'||b.password.length<8||
         b.password.length>128) {
        fail('Nhập họ tên, email hợp lệ và mật khẩu từ 8 ký tự');
      }

      if(one('SELECT id FROM users WHERE email=?',email)) {
        fail('Email đã tồn tại',409);
      }

      let id=initUser(name,email,b.password);
      session(res,id);
      audit(id,'register');
      return json(res,{name,email},201);
    }

    if(!user) fail('Vui lòng đăng nhập',401);
    let u=user.id;

    if(p==='/api/logout'&&m==='POST') {
      audit(u,'logout');
      run('DELETE FROM sessions WHERE token=?',token);

      res.setHeader('Set-Cookie',
        'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');

      return json(res,{ok:true});
    }

    if(p==='/api/data'&&m==='GET') {
      return json(res,{user,month:month(),...userData(u)});
    }

    if(await extraRoutes(req,res,p,m,user)) return;

    if(['POST','PUT','DELETE'].includes(m)) {
      audit(u,'request '+m+' '+p.replace(/\/\d+$/,'/:id'));
    }

    if((p==='/api/goals'&&m==='POST')||
       (/^\/api\/goals\/\d+$/.test(p)&&['PUT','DELETE'].includes(m))) {

      let id=Number(p.split('/').pop());
      let existing=m==='POST'?null:
        one('SELECT * FROM goals WHERE id=? AND user_id=?',id,u);

      if(m!=='POST'&&!existing) fail('Không tìm thấy mục tiêu',404);

      if(m==='DELETE') {
        run('DELETE FROM goals WHERE id=? AND user_id=?',id,u);
        return json(res,{ok:true});
      }

      let b=await body(req);
      let name=str(b.name,80),target=Number(b.target),saved=Number(b.saved);

      if(!name||!positive(target)||!Number.isSafeInteger(saved)||
         saved<0||saved>1e12||!validDate(b.deadline)||!colorOk(b.color)) {
        fail('Thông tin mục tiêu không hợp lệ');
      }

      if(m==='POST') {
        run('INSERT INTO goals(user_id,name,target,saved,deadline,color) VALUES(?,?,?,?,?,?)',
          u,name,target,saved,b.deadline,b.color);
      } else {
        run('UPDATE goals SET name=?,target=?,saved=?,deadline=?,color=? WHERE id=? AND user_id=?',
          name,target,saved,b.deadline,b.color,id,u);
      }

      return json(res,{ok:true},m==='POST'?201:200);
    }

    if(p==='/api/transactions'&&m==='POST') {
      let v=txInput(await body(req),u);
      run('INSERT INTO transactions(user_id,category_id,amount,date,note,method,wallet_id) VALUES(?,?,?,?,?,?,?)',
        u,...v);
      return json(res,{ok:true},201);
    }

    let match=p.match(/^\/api\/(transactions|categories|budgets)\/(\d+)$/);

    if(match) {
      let [,table,id]=match;
      id=Number(id);

      let row=one(`SELECT * FROM ${table} WHERE id=? AND user_id=?`,id,u);

      if(!row) fail('Không tìm thấy bản ghi',404);

      if(table==='transactions'&&
         one('SELECT id FROM bill_payments WHERE transaction_id=?',id)) {
        fail('Giao dịch hóa đơn: hãy hoàn tác trong trang Hóa đơn');
      }

      if(m==='DELETE') {
        if(table==='categories'&&(
          one('SELECT id FROM transactions WHERE category_id=?',id)||
          one('SELECT id FROM budgets WHERE category_id=?',id)||
          one('SELECT id FROM bills WHERE category_id=?',id)
        )) fail('Danh mục đang được sử dụng');

        run(`DELETE FROM ${table} WHERE id=? AND user_id=?`,id,u);
        return json(res,{ok:true});
      }

      if(m==='PUT'&&table==='transactions') {
        let v=txInput(await body(req),u);

        run('UPDATE transactions SET category_id=?,amount=?,date=?,note=?,method=?,wallet_id=? WHERE id=? AND user_id=?',
          ...v,id,u);

        return json(res,{ok:true});
      }

      if(m==='PUT'&&table==='categories') {
        let b=await body(req),name=str(b.name,50);

        if(!name) fail('Tên danh mục không hợp lệ');

        let color=b.color||row.color;
        if(!colorOk(color)) fail('Màu không hợp lệ');

        run('UPDATE categories SET name=?,color=? WHERE id=? AND user_id=?',
          name,color,id,u);
        return json(res,{ok:true});
      }
    }

    if(p==='/api/categories'&&m==='POST') {
      let b=await body(req),name=str(b.name,50);

      if(!name||!['income','expense'].includes(b.type)||!colorOk(b.color)) {
        fail('Danh mục không hợp lệ');
      }

      run('INSERT INTO categories(user_id,name,type,color) VALUES(?,?,?,?)',
        u,name,b.type,b.color);

      return json(res,{ok:true},201);
    }

    if(p==='/api/budgets'&&m==='POST') {
      let b=await body(req),c=ownedCategory(b.category_id,u);

      if(c.type!=='expense'||!validMonth(b.month)||!positive(b.amount)) {
        fail('Ngân sách không hợp lệ');
      }

      run('INSERT INTO budgets(user_id,category_id,month,amount) VALUES(?,?,?,?) ON CONFLICT(user_id,category_id,month) DO UPDATE SET amount=excluded.amount',
        u,c.id,b.month,Number(b.amount));

      return json(res,{ok:true});
    }

    fail('Không tìm thấy đường dẫn',404);

  } catch(e) {
    if(e.code==='ERR_SQLITE_ERROR'&&String(e.message).includes('UNIQUE')) {
      return json(res,{error:'Dữ liệu đã tồn tại'},409);
    }

    if(!e.status) console.error(e);

    json(res,{
      error:e.status?e.message:'Lỗi máy chủ'
    },e.status||500);
  }
});

server.listen(Number(process.env.PORT||3000),'127.0.0.1',()=>{
  console.log('FinTrack: http://localhost:'+(process.env.PORT||3000));
});
