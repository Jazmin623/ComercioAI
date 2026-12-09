const express = require('express');
const cors = require('cors');
const axios = require('axios');
const { Pool } = require('pg');
const { auth } = require("./auth");
const { fromNodeHeaders, toNodeHandler } = require("better-auth/node");

const app = express();
app.use(cors({
  origin: [
    "http://localhost:8080", 
    "http://localhost:5500", 
    "http://127.0.0.1:5500", 
    "http://localhost:3000"
  ],
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "Cookie", "Accept", "X-Requested-With"]
}));
app.use(express.json());
app.all("/api/auth/*", toNodeHandler(auth));

async function requireAuth(req, res, next) {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers)
    });
    if (!session) {
      return res.status(401).json({ error: "未登录，请先登录账号" });
    }
    req.userId = session.user.id;
    next();
  } catch (error) {
    console.error("鉴权失败:", error);
    res.status(500).json({ error: "服务器鉴权错误" });
  }
}

const DB_URL = process.env.DATABASE_URL || 'postgresql://neondb_owner:npg_DtrwmGAn85Ey@ep-withered-term-bdahqc1p-pooler.c-8.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require';
const pool = new Pool({ connectionString: DB_URL });

const API_KEY = process.env.API_KEY || 'sk-4fb593fab9364e8fab76c31a0ea4a3b7'; 
app.post('/api/parse-inquiry', requireAuth, async (req, res) => {
  const inquiryText = req.body.text;
  if (!inquiryText) return res.status(400).json({ error: "没有收到文本" });
  try {
    const response = await axios.post('https://api.deepseek.com/chat/completions', {
      model: "deepseek-chat",
      messages: [
        { role: "system", content: "你是一个资深的外贸专家。请提取西语询盘中的信息。请严格输出JSON格式，包含以下字段：product, quantity, deadline, incoterm, port, finance。如果未明确提及某字段，请填 '未提及'。不要输出任何其他文字。" },
        { role: "user", content: inquiryText }
      ],
      temperature: 0.1
    }, { headers: { 'Authorization': `Bearer ${API_KEY}`, 'Content-Type': 'application/json' } });
    res.json(JSON.parse(response.data.choices[0].message.content));
  } catch (error) { res.status(500).json({ error: "AI 解析失败" }); }
});

app.post('/api/generate-reply', requireAuth, async (req, res) => {
  const parsedData = req.body;
  const tone = parsedData.tone || 'formal'; 
  try {
    let toneInstruction = "使用极其正式、严谨的商务口吻。";
    if (tone === 'friendly') toneInstruction = "使用热情、友好的口吻。";
    else if (tone === 'concise') toneInstruction = "使用极度简明扼要的口吻。";
    
    const prompt = `你是一个资深的外贸业务员。请根据以下信息，用西班牙语写一封回复邮件。
    产品：${parsedData.product || '未提及'} 数量：${parsedData.quantity || '未提及'}
    交期：${parsedData.deadline || '未提及'} 贸易术语：${parsedData.incoterm || '未提及'}
    港口：${parsedData.port || '未提及'} 付款条件：${parsedData.finance || '未提及'}
    语气要求：${toneInstruction}
    直接输出邮件正文，不要Markdown标记。`;

    const response = await axios.post('https://api.deepseek.com/chat/completions', {
      model: "deepseek-chat",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.6 
    }, { headers: { 'Authorization': `Bearer ${API_KEY}`, 'Content-Type': 'application/json' } });
    res.json({ reply: response.data.choices[0].message.content });
  } catch (error) { res.status(500).json({ error: "生成回复失败" }); }
});

app.post('/api/ai-lookup', requireAuth, async (req, res) => {
  const keyword = req.body.keyword;
  if (!keyword) return res.status(400).json({ error: "没有收到查询词" });
  try {
    const prompt = `你是一个外贸西语词典。请帮我查询词语："${keyword}"。严格输出 JSON 格式，包含四个字段：es, zh, example, tag (分类：外贸/财税/物流)。不要输出任何多余文本。`;
    const response = await axios.post('https://api.deepseek.com/chat/completions', {
      model: "deepseek-chat", messages: [{ role: "user", content: prompt }], temperature: 0.1
    }, { headers: { 'Authorization': `Bearer ${API_KEY}`, 'Content-Type': 'application/json' } });
    res.json(JSON.parse(response.data.choices[0].message.content));
  } catch (error) { res.status(500).json({ error: "查词失败" }); }
});
app.get('/api/inquiries', requireAuth, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM inquiries WHERE user_id = $1 ORDER BY created_at DESC', [req.userId]);
    const inquiries = result.rows.map(r => ({
      id: r.id, customerName: r.customer_name, product: r.product, quantity: r.quantity,
      deadline: r.deadline, incoterm: r.incoterm, port: r.port, finance: r.finance, status: r.status, createdAt: r.created_at
    }));
    res.json(inquiries);
  } catch (err) { 
    console.error("读取 inquiries 失败:", err.message);
    res.status(500).json({ error: "读取失败" }); 
  }
});

app.post('/api/inquiries', requireAuth, async (req, res) => {
  const data = req.body;
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const newId = `INQ-${dateStr}-${Date.now().toString().slice(-4)}`;
  const createdAt = new Date().toISOString().slice(0, 10);
  
  try {
     await pool.query(
      `INSERT INTO inquiries (id, customer_name, product, quantity, deadline, incoterm, port, finance, status, created_at, user_id) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [newId, data.customerName, data.product, data.quantity, data.deadline, data.incoterm, data.port, data.finance, 'Nuevo', createdAt, req.userId]
    );
  await pool.query(
      `INSERT INTO customers (name, user_id) VALUES ($1, $2)`,
      [data.customerName, req.userId]
    );
    res.json({ message: "保存成功", inquiry: { ...data, id: newId, createdAt, status: 'Nuevo' } });
  } catch (err) { 
    console.error("保存 inquiry 失败:", err.message);
    res.status(500).json({ error: "保存失败", details: err.message }); 
  }
});

app.patch('/api/inquiries/:id', requireAuth, async (req, res) => {
  try {
    await pool.query('UPDATE inquiries SET status = $1 WHERE id = $2 AND user_id = $3', [req.body.status, req.params.id, req.userId]);
    res.json({ message: "更新成功" });
  } catch (err) { res.status(500).json({ error: "更新失败" }); }
});

app.delete('/api/inquiries/:id', requireAuth, async (req, res) => {
  try {
    await pool.query('DELETE FROM inquiries WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    res.json({ message: "删除成功" });
  } catch (err) { res.status(500).json({ error: "删除失败" }); }
});
   app.get('/api/customers', requireAuth, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM customers WHERE user_id = $1 ORDER BY id DESC', [req.userId]);
    res.json(result.rows);
  } catch (err) { 
    console.error("读取 customers 失败:", err.message);
    res.status(500).json({ error: "读取失败" }); 
  }
});

app.post('/api/customers', requireAuth, async (req, res) => {
  const c = req.body;
  try {
 await pool.query(
      `INSERT INTO customers (name, company, country, email, phone, lang, notes, status, user_id) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [c.name, c.company, c.country, c.email, c.phone, c.lang, c.notes, c.status, req.userId]
    );
    res.json({ message: "客户保存成功" });
  } catch (err) { 
    console.error("插入客户失败:", err.message); 
    res.status(500).json({ error: "保存失败", details: err.message }); 
  }
});

app.delete('/api/customers/:name', requireAuth, async (req, res) => {
  try {
    await pool.query('DELETE FROM customers WHERE name = $1 AND user_id = $2', [req.params.name, req.userId]);
    res.json({ message: "删除成功" });
  } catch (err) { res.status(500).json({ error: "删除失败" }); }
});
   app.get('/api/followups', requireAuth, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM followups WHERE user_id = $1 ORDER BY id DESC', [req.userId]);
    const records = result.rows.map(r => ({
      id: r.id.toString(), customerName: r.customer_name, date: r.date, channel: r.channel, note: r.note, nextDate: r.next_date
    }));
    res.json(records);
  } catch (err) { res.status(500).json({ error: "读取失败" }); }
});

app.post('/api/followups', requireAuth, async (req, res) => {
  const r = req.body;
  try {
    await pool.query(
      `INSERT INTO followups (customer_name, date, channel, note, next_date, user_id) 
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [r.customerName, r.date, r.channel, r.note, r.nextDate, req.userId]
    );
    res.json({ message: "添加成功" });
  } catch (err) { res.status(500).json({ error: "添加失败" }); }
});

app.get('/api/feedback', requireAuth, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM feedback WHERE user_id = $1 ORDER BY id DESC', [req.userId]);
    const feedbacks = result.rows.map(f => ({
      id: f.id.toString(), type: f.type, content: f.content, user: f.user_name, status: f.status, createdAt: f.created_at
    }));
    res.json(feedbacks);
  } catch (err) { res.status(500).json({ error: "读取失败" }); }
});

app.post('/api/feedback', requireAuth, async (req, res) => {
  const fb = req.body;
  const dateStr = new Date().toISOString().slice(0, 10);
  try {
    await pool.query(
      `INSERT INTO feedback (type, content, user_name, status, created_at, user_id) 
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [fb.type, fb.content, fb.user || '匿名用户', '待处理', dateStr, req.userId]
    );
    res.json({ message: "提交成功" });
  } catch (err) { res.status(500).json({ error: "提交失败" }); }
});

app.patch('/api/feedback/:id', requireAuth, async (req, res) => {
  try {
    await pool.query('UPDATE feedback SET status = $1 WHERE id = $2 AND user_id = $3', [req.body.status, req.params.id, req.userId]);
    res.json({ message: "状态更新成功" });
  } catch (err) { res.status(500).json({ error: "更新失败" }); }
});
app.delete('/api/inquiries/:id', requireAuth, async (req, res) => {
  try {
    await pool.query('DELETE FROM inquiries WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    res.json({ message: "删除成功" });
  } catch (err) { res.status(500).json({ error: "删除失败" }); }
});

app.get('/api/customers', requireAuth, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM customers WHERE user_id = $1 ORDER BY id DESC', [req.userId]);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: "读取失败" }); }
});

app.post('/api/customers', requireAuth, async (req, res) => {
  const c = req.body;
  try {
    await pool.query(
      `INSERT INTO customers (name, company, country, email, phone, lang, notes, status, user_id) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (name) DO UPDATE SET company=$2, country=$3, email=$4, phone=$5, status=$8`,
      [c.name, c.company, c.country, c.email, c.phone, c.lang, c.notes, c.status, req.userId]
    );
    res.json({ message: "客户保存成功" });
  } catch (err) { res.status(500).json({ error: "保存失败" }); }
});

app.delete('/api/customers/:name', requireAuth, async (req, res) => {
  try {
    await pool.query('DELETE FROM customers WHERE name = $1 AND user_id = $2', [req.params.name, req.userId]);
    res.json({ message: "删除成功" });
  } catch (err) { res.status(500).json({ error: "删除失败" }); }
});

app.get('/api/followups', requireAuth, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM followups WHERE user_id = $1 ORDER BY id DESC', [req.userId]);
    const records = result.rows.map(r => ({
      id: r.id.toString(), customerName: r.customer_name, date: r.date, channel: r.channel, note: r.note, nextDate: r.next_date
    }));
    res.json(records);
  } catch (err) { res.status(500).json({ error: "读取失败" }); }
});

app.post('/api/followups', requireAuth, async (req, res) => {
  const r = req.body;
  try {
    await pool.query(
      `INSERT INTO followups (customer_name, date, channel, note, next_date, user_id) 
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [r.customerName, r.date, r.channel, r.note, r.nextDate, req.userId]
    );
    res.json({ message: "添加成功" });
  } catch (err) { res.status(500).json({ error: "添加失败" }); }
});

app.get('/api/feedback', requireAuth, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM feedback WHERE user_id = $1 ORDER BY id DESC', [req.userId]);
    const feedbacks = result.rows.map(f => ({
      id: f.id.toString(), type: f.type, content: f.content, user: f.user_name, status: f.status, createdAt: f.created_at
    }));
    res.json(feedbacks);
  } catch (err) { res.status(500).json({ error: "读取失败" }); }
});

app.post('/api/feedback', requireAuth, async (req, res) => {
  const fb = req.body;
  const dateStr = new Date().toISOString().slice(0, 10);
  try {
    await pool.query(
      `INSERT INTO feedback (type, content, user_name, status, created_at, user_id) 
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [fb.type, fb.content, fb.user || '匿名用户', '待处理', dateStr, req.userId]
    );
    res.json({ message: "提交成功" });
  } catch (err) { res.status(500).json({ error: "提交失败" }); }
});

app.patch('/api/feedback/:id', requireAuth, async (req, res) => {
  try {
    await pool.query('UPDATE feedback SET status = $1 WHERE id = $2 AND user_id = $3', [req.body.status, req.params.id, req.userId]);
    res.json({ message: "状态更新成功" });
  } catch (err) { res.status(500).json({ error: "更新失败" }); }
});
app.get('/api/conversations', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM conversations WHERE user_id = $1 ORDER BY updated_at DESC', 
      [req.userId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("获取会话列表失败:", err.message);
    res.status(500).json({ error: "获取失败", details: err.message });
  }
});
app.post('/api/conversations', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'INSERT INTO conversations (user_id, title) VALUES ($1, $2) RETURNING *',
      [req.userId, req.body.title || '新对话']
    );
    res.json(result.rows[0]);
  } catch (err) {
    console.error("创建会话失败:", err.message);
    res.status(500).json({ error: "创建失败", details: err.message });
  }
});
app.get('/api/conversations/:id/messages', requireAuth, async (req, res) => {
  try {
    const convCheck = await pool.query('SELECT * FROM conversations WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    if (convCheck.rows.length === 0) return res.status(403).json({ error: "无权访问此会话" });

    const result = await pool.query(
      'SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC', 
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("获取消息失败:", err.message);
    res.status(500).json({ error: "获取失败", details: err.message });
  }
});
  app.post('/api/conversations/:id/messages', requireAuth, async (req, res) => {
  try {
    const { role, content } = req.body;
    const result = await pool.query(
      'INSERT INTO messages (conversation_id, user_id, role, content) VALUES ($1, $2, $3, $4) RETURNING *',
      [req.params.id, req.userId, role, content]
    );
      await pool.query('UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = $1', [req.params.id]);
    
    res.json(result.rows[0]);
  } catch (err) {
    console.error("保存消息失败:", err.message);
    res.status(500).json({ error: "保存失败", details: err.message });
  }
});
if (process.env.NODE_ENV !== 'production') {
 app.post('/api/chat', requireAuth, async (req, res) => {
  const userMessage = req.body.message;
  if (!userMessage) return res.status(400).json({ error: "消息不能为空" });

  try {
     const response = await axios.post('https://api.deepseek.com/chat/completions', {
      model: "deepseek-chat",
      messages: [
        { role: "system", content: "你是 ComercioAI 助手，精通西班牙语、国际贸易、外贸流程。请用专业、热情的口吻回答用户的问题，如果需要使用西班牙语，请附上中文翻译。" },
        { role: "user", content: userMessage }
      ],
      temperature: 0.7
    }, { headers: { 'Authorization': `Bearer ${API_KEY}`, 'Content-Type': 'application/json' } });

    res.json({ reply: response.data.choices[0].message.content });
  } catch (error) {
    console.error("AI 对话失败:", error.message);
    res.status(500).json({ error: "AI 响应失败" });
  }
});

  app.listen(3000, () => { console.log("🚀 本地后端已启动: http://localhost:3000"); });
}
module.exports = app;