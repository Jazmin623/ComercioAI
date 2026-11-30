const express = require('express');
const cors = require('cors');
const axios = require('axios');
const { Pool } = require('pg');

const app = express();
app.use(cors());
app.use(express.json());
const DB_URL = process.env.DATABASE_URL || 'postgresql://neondb_owner:npg_DtrwmGAn85Ey@ep-withered-term-bdahqc1p-pooler.c-8.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require';
const pool = new Pool({ connectionString: DB_URL });
const API_KEY = process.env.API_KEY || 'sk-你的真实Key填在这里'; 
async function initDB() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS customers (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) UNIQUE NOT NULL,
        company VARCHAR(100), country VARCHAR(50), email VARCHAR(100), phone VARCHAR(50), lang VARCHAR(50), notes TEXT, status VARCHAR(50)
      );
      CREATE TABLE IF NOT EXISTS inquiries (
        id VARCHAR(50) PRIMARY KEY,
        customer_name VARCHAR(100) NOT NULL,
        product VARCHAR(100), quantity VARCHAR(50), deadline VARCHAR(50), incoterm VARCHAR(50), port VARCHAR(50), finance VARCHAR(100), status VARCHAR(50), created_at VARCHAR(50)
      );
      CREATE TABLE IF NOT EXISTS followups (
        id SERIAL PRIMARY KEY,
        customer_name VARCHAR(100) NOT NULL,
        date VARCHAR(50), channel VARCHAR(50), note TEXT, next_date VARCHAR(50)
      );
       CREATE TABLE IF NOT EXISTS feedback (
        id SERIAL PRIMARY KEY,
        type VARCHAR(50),
        content TEXT,
        user_name VARCHAR(100),
        status VARCHAR(50) DEFAULT '待处理',
        created_at VARCHAR(50)
      );
    `);
    console.log("✅ 云端数据库表初始化完成");
  } catch (err) {
    console.error("❌ 数据库初始化失败，请检查 DB_URL 和密码是否正确！报错信息:", err);
  }
}
initDB();
app.post('/api/parse-inquiry', async (req, res) => {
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
app.post('/api/generate-reply', async (req, res) => {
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
app.post('/api/ai-lookup', async (req, res) => {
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
app.get('/api/inquiries', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM inquiries ORDER BY created_at DESC');
    const inquiries = result.rows.map(r => ({
      id: r.id, customerName: r.customer_name, product: r.product, quantity: r.quantity,
      deadline: r.deadline, incoterm: r.incoterm, port: r.port, finance: r.finance, status: r.status, createdAt: r.created_at
    }));
    res.json(inquiries);
  } catch (err) { console.error("读取询盘失败:", err); res.status(500).json({ error: "读取失败" }); }
});

app.post('/api/inquiries', async (req, res) => {
  const data = req.body;
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const newId = `INQ-${dateStr}-${Date.now().toString().slice(-4)}`;
  const createdAt = new Date().toISOString().slice(0, 10);
  
  try {
    await pool.query(
      `INSERT INTO inquiries (id, customer_name, product, quantity, deadline, incoterm, port, finance, status, created_at) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [newId, data.customerName, data.product, data.quantity, data.deadline, data.incoterm, data.port, data.finance, 'Nuevo', createdAt]
    );
    await pool.query(
      `INSERT INTO customers (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`,
      [data.customerName]
    );
    res.json({ message: "保存成功", inquiry: { ...data, id: newId, createdAt, status: 'Nuevo' } });
  } catch (err) { console.error("保存询盘失败:", err); res.status(500).json({ error: "保存失败" }); }
});

app.patch('/api/inquiries/:id', async (req, res) => {
  try {
    await pool.query('UPDATE inquiries SET status = $1 WHERE id = $2', [req.body.status, req.params.id]);
    res.json({ message: "更新成功" });
  } catch (err) { res.status(500).json({ error: "更新失败" }); }
});

app.delete('/api/inquiries/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM inquiries WHERE id = $1', [req.params.id]);
    res.json({ message: "删除成功" });
  } catch (err) { res.status(500).json({ error: "删除失败" }); }
});
app.get('/api/customers', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM customers ORDER BY id DESC');
    res.json(result.rows);
  } catch (err) { console.error("读取客户失败:", err); res.status(500).json({ error: "读取失败" }); }
});

app.post('/api/customers', async (req, res) => {
  const c = req.body;
  try {
    await pool.query(
      `INSERT INTO customers (name, company, country, email, phone, lang, notes, status) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (name) DO UPDATE SET company=$2, country=$3, email=$4, phone=$5, status=$8`,
      [c.name, c.company, c.country, c.email, c.phone, c.lang, c.notes, c.status]
    );
    res.json({ message: "客户保存成功" });
  } catch (err) { console.error("保存客户失败:", err); res.status(500).json({ error: "保存失败" }); }
});
app.delete('/api/customers/:name', async (req, res) => {
  try {
    await pool.query('DELETE FROM customers WHERE name = $1', [req.params.name]);
    res.json({ message: "删除成功" });
  } catch (err) { 
    console.error("删除客户失败:", err); 
    res.status(500).json({ error: "删除失败" }); 
  }
});
app.get('/api/followups', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM followups ORDER BY id DESC');
    const records = result.rows.map(r => ({
      id: r.id.toString(), customerName: r.customer_name, date: r.date, channel: r.channel, note: r.note, nextDate: r.next_date
    }));
    res.json(records);
  } catch (err) { res.status(500).json({ error: "读取失败" }); }
});

app.post('/api/followups', async (req, res) => {
  const r = req.body;
  try {
    await pool.query(
      `INSERT INTO followups (customer_name, date, channel, note, next_date) 
       VALUES ($1, $2, $3, $4, $5)`,
      [r.customerName, r.date, r.channel, r.note, r.nextDate]
    );
    res.json({ message: "添加成功" });
  } catch (err) { res.status(500).json({ error: "添加失败" }); }
});
app.get('/api/feedback', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM feedback ORDER BY id DESC');
    const feedbacks = result.rows.map(f => ({
      id: f.id.toString(), type: f.type, content: f.content, user: f.user_name, status: f.status, createdAt: f.created_at
    }));
    res.json(feedbacks);
  } catch (err) { res.status(500).json({ error: "读取失败" }); }
});

app.post('/api/feedback', async (req, res) => {
  const fb = req.body;
  const dateStr = new Date().toISOString().slice(0, 10);
  try {
    await pool.query(
      `INSERT INTO feedback (type, content, user_name, status, created_at) 
       VALUES ($1, $2, $3, $4, $5)`,
      [fb.type, fb.content, fb.user || '匿名用户', '待处理', dateStr]
    );
    res.json({ message: "提交成功" });
  } catch (err) { console.error("提交反馈失败:", err); res.status(500).json({ error: "提交失败" }); }
});

app.patch('/api/feedback/:id', async (req, res) => {
  try {
    await pool.query('UPDATE feedback SET status = $1 WHERE id = $2', [req.body.status, req.params.id]);
    res.json({ message: "状态更新成功" });
  } catch (err) { res.status(500).json({ error: "更新失败" }); }
});
if (process.env.NODE_ENV !== 'production') {
  app.listen(3000, () => { console.log("🚀 本地后端已启动: http://localhost:3000"); });
}

module.exports = app;