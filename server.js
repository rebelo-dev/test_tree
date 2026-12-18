const express = require('express');
const { Pool } = require('pg');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

const pool = new Pool({
    host: process.env.PGHOST || 'localhost',
    port: Number(process.env.PGPORT || 5432),
    database: process.env.PGDATABASE || 'testdb',
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD || ''
});

app.use(express.json());
app.use(express.static(__dirname));

async function ensureSeedData() {
    const countRes = await pool.query('SELECT COUNT(*)::int AS total FROM product_variants');
    if (countRes.rows[0].total > 0) return;

    const sampleRows = [
        {
            code: 'ALU-PRF-101',
            barcode: 'ALU-101-ANT',
            description: 'Perfil Aro Janela Batente (Barra 6m)',
            category: 'Aluminio - Perfil',
            color: 'Antracite',
            qty_available: 18,
            qty_min: 12,
            qty_ordered: 0,
            qty_reserved_works: 6,
            unit_measure: 'barra',
            price_base: 28.50,
            price_markup_pct: 0,
            last_count_date: '2026-12-01'
        },
        {
            code: 'ALU-PRF-101',
            barcode: 'ALU-101-BRC',
            description: 'Perfil Aro Janela Batente (Barra 6m)',
            category: 'Aluminio - Perfil',
            color: 'Branco',
            qty_available: 5,
            qty_min: 15,
            qty_ordered: 0,
            qty_reserved_works: 8,
            unit_measure: 'barra',
            price_base: 24.00,
            price_markup_pct: 0,
            last_count_date: '2026-12-01'
        },
        {
            code: 'PVC-GL-8001',
            barcode: 'PVC-8001-BRC',
            description: 'Perfil Gealan S8000 Aro 74mm',
            category: 'PVC - Perfil Gealan',
            color: 'Branco',
            qty_available: 42,
            qty_min: 30,
            qty_ordered: 0,
            qty_reserved_works: 14,
            unit_measure: 'barra',
            price_base: 31.20,
            price_markup_pct: 27.3,
            last_count_date: '2026-12-10'
        },
        {
            code: 'PVC-GL-8001',
            barcode: 'PVC-8001-ANT',
            description: 'Perfil Gealan S8000 Aro 74mm',
            category: 'PVC - Perfil Gealan',
            color: 'Antracite',
            qty_available: 8,
            qty_min: 20,
            qty_ordered: 0,
            qty_reserved_works: 12,
            unit_measure: 'barra',
            price_base: 38.90,
            price_markup_pct: 27.3,
            last_count_date: '2026-12-10'
        },
        {
            code: 'BIT-GL-904',
            barcode: 'BIT-904-BRC',
            description: 'Bite Vidro Duplo 24mm Gealan',
            category: 'Bites - Gealan',
            color: 'Branco',
            qty_available: 14,
            qty_min: 20,
            qty_ordered: 30,
            qty_reserved_works: 14,
            unit_measure: 'barra',
            price_base: 6.80,
            price_markup_pct: 0,
            last_count_date: '2026-12-12'
        },
        {
            code: 'FAB-GRD-019',
            barcode: 'FAB-019-INO',
            description: 'Suporte Fixacao Guarda Vidro',
            category: 'Fabrica - Acess. Guardas',
            color: 'Inox',
            qty_available: 6,
            qty_min: 16,
            qty_ordered: 0,
            qty_reserved_works: 4,
            unit_measure: 'un',
            price_base: 14.20,
            price_markup_pct: 0,
            last_count_date: '2026-12-15'
        }
    ];

    for (const r of sampleRows) {
        let catId = null;
        if (r.category) {
            const catRes = await pool.query('SELECT id FROM categories WHERE name = $1', [r.category]);
            if (catRes.rows.length > 0) {
                catId = catRes.rows[0].id;
            } else {
                const insCat = await pool.query('INSERT INTO categories (name) VALUES ($1) RETURNING id', [r.category]);
                catId = insCat.rows[0].id;
            }
        }

        let prodId;
        const prodRes = await pool.query('SELECT id FROM products WHERE code = $1', [r.code]);
        if (prodRes.rows.length > 0) {
            prodId = prodRes.rows[0].id;
        } else {
            const insProd = await pool.query(
                'INSERT INTO products (code, description, category_id, unit_measure) VALUES ($1, $2, $3, $4) RETURNING id',
                [r.code, r.description, catId, r.unit_measure]
            );
            prodId = insProd.rows[0].id;
        }

        await pool.query(
            `INSERT INTO product_variants
       (product_id, color_variant, barcode, qty_available, qty_min, qty_ordered, qty_reserved_works, unit_price_cents, price_markup_pct, last_count_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (product_id, color_variant) DO NOTHING`,
            [
                prodId,
                r.color,
                r.barcode,
                r.qty_available,
                r.qty_min,
                r.qty_ordered,
                r.qty_reserved_works,
                Math.round(r.price_base * 100),
                r.price_markup_pct,
                r.last_count_date
            ]
        );
    }

    const firstVar = await pool.query('SELECT id FROM product_variants ORDER BY id ASC LIMIT 1');
    if (firstVar.rows.length > 0) {
        await pool.query(
            `INSERT INTO stock_movements (variant_id, movement_type, quantity, work_ref, note, user_id)
       VALUES ($1, 'IN', 18, 'SEED', 'Carga inicial de demonstracao na BD', NULL)`,
            [firstVar.rows[0].id]
        );
    }
}

app.get('/api/stock', async (req, res) => {
    try {
        const stockQuery = `
      SELECT
        pv.id,
        p.code,
        COALESCE(pv.barcode, p.code) AS barcode,
        p.description,
        COALESCE(c.name, 'Geral') AS category,
        pv.color_variant AS color,
        pv.qty_available::float AS "qtyAvailable",
        pv.qty_min::float AS "qtyMin",
        pv.qty_ordered::float AS "qtyOrdered",
        pv.qty_reserved_works::float AS "qtyReserved",
        p.unit_measure AS unit,
        (pv.unit_price_cents::float / 100.0) AS "priceBase",
        pv.price_markup_pct::float AS "markupPct",
        TO_CHAR(pv.last_count_date, 'YYYY-MM-DD') AS "lastCount"
      FROM product_variants pv
      JOIN products p ON p.id = pv.product_id
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.is_active = TRUE
      ORDER BY pv.id DESC
    `;

        const movQuery = `
      SELECT
        TO_CHAR(sm.created_at, 'YYYY-MM-DD HH24:MI') AS ts,
        sm.movement_type AS type,
        p.code,
        pv.color_variant AS color,
        sm.quantity::float AS qty,
        COALESCE(sm.work_ref, '—') AS work,
        COALESCE(sm.note, '—') AS note,
        COALESCE(u.name, 'Sistema / Local') AS "user"
      FROM stock_movements sm
      JOIN product_variants pv ON pv.id = sm.variant_id
      JOIN products p ON p.id = pv.product_id
      LEFT JOIN users u ON u.id = sm.user_id
      ORDER BY sm.created_at DESC, sm.id DESC
      LIMIT 200
    `;

        const [stockRes, movRes] = await Promise.all([
            pool.query(stockQuery),
            pool.query(movQuery)
        ]);

        res.json({ items: stockRes.rows, movements: movRes.rows });
    } catch (err) {
        console.error('Erro em GET /api/stock:', err);
        res.status(500).json({ error: 'Erro ao consultar stock na base de dados.' });
    }
});

app.post('/api/products', async (req, res) => {
    const client = await pool.connect();
    try {
        const code = String(req.body.code || '').trim().toUpperCase();
        const barcode = String(req.body.barcode || '').trim().toUpperCase() || code;
        const description = String(req.body.description || '').trim();
        const category = String(req.body.category || '').trim() || 'Geral';
        const color = String(req.body.color || '').trim() || 'Sem cor';
        const qtyAvailable = Math.max(0, Number(req.body.qtyAvailable) || 0);
        const qtyMin = Math.max(0, Number(req.body.qtyMin) || 0);
        const unit = String(req.body.unit || '').trim() || 'un';
        const priceBase = Math.max(0, Number(req.body.priceBase) || 0);
        const markupPct = Math.max(0, Number(req.body.markupPct) || 0);
        const work = String(req.body.work || '').trim() || '—';

        if (!code || !description) {
            return res.status(400).json({ error: 'Codigo e descricao sao obrigatorios.' });
        }

        await client.query('BEGIN');

        let catId = null;
        const catRes = await client.query('SELECT id FROM categories WHERE name = $1', [category]);
        if (catRes.rows.length > 0) {
            catId = catRes.rows[0].id;
        } else {
            const insCat = await client.query('INSERT INTO categories (name) VALUES ($1) RETURNING id', [category]);
            catId = insCat.rows[0].id;
        }

        let prodId;
        const prodRes = await client.query('SELECT id FROM products WHERE code = $1', [code]);
        if (prodRes.rows.length > 0) {
            prodId = prodRes.rows[0].id;
            await client.query(
                'UPDATE products SET description = $1, category_id = $2, unit_measure = $3 WHERE id = $4',
                [description, catId, unit, prodId]
            );
        } else {
            const insProd = await client.query(
                'INSERT INTO products (code, description, category_id, unit_measure) VALUES ($1, $2, $3, $4) RETURNING id',
                [code, description, catId, unit]
            );
            prodId = insProd.rows[0].id;
        }

        const varRes = await client.query(
            `INSERT INTO product_variants
       (product_id, color_variant, barcode, qty_available, qty_min, qty_ordered, qty_reserved_works, unit_price_cents, price_markup_pct, last_count_date)
       VALUES ($1, $2, $3, $4, $5, 0, 0, $6, $7, CURRENT_DATE)
       ON CONFLICT (product_id, color_variant)
       DO UPDATE SET
         barcode = EXCLUDED.barcode,
         qty_available = product_variants.qty_available + EXCLUDED.qty_available,
         qty_min = EXCLUDED.qty_min,
         unit_price_cents = EXCLUDED.unit_price_cents,
         price_markup_pct = EXCLUDED.price_markup_pct,
         last_count_date = CURRENT_DATE
       RETURNING id`,
            [prodId, color, barcode, qtyAvailable, qtyMin, Math.round(priceBase * 100), markupPct]
        );

        const variantId = varRes.rows[0].id;

        if (qtyAvailable > 0) {
            await client.query(
                `INSERT INTO stock_movements (variant_id, movement_type, quantity, work_ref, note, user_id)
         VALUES ($1, 'IN', $2, $3, 'Entrada inicial de novo produto', NULL)`,
                [variantId, qtyAvailable, work]
            );
        }

        await client.query('COMMIT');
        res.status(201).json({ id: variantId });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Erro em POST /api/products:', err);
        res.status(500).json({ error: 'Erro ao guardar produto na base de dados.' });
    } finally {
        client.release();
    }
});

app.post('/api/movements', async (req, res) => {
    const client = await pool.connect();
    try {
        const variantId = Number(req.body.variantId);
        const type = String(req.body.type || '').toUpperCase();
        const qty = Number(req.body.qty);
        const work = String(req.body.work || '').trim() || '—';
        const note = String(req.body.note || '').trim() || '—';

        const allowedTypes = ['IN', 'OUT', 'ORDER', 'ADJUST'];
        if (!variantId || !allowedTypes.includes(type) || Number.isNaN(qty) || qty < 0) {
            return res.status(400).json({ error: 'Dados de movimento invalidos.' });
        }

        await client.query('BEGIN');

        const curRes = await client.query(
            'SELECT id, qty_available, qty_ordered FROM product_variants WHERE id = $1 FOR UPDATE',
            [variantId]
        );
        if (curRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Variante nao encontrada.' });
        }

        let newAvail = Number(curRes.rows[0].qty_available);
        let newOrdered = Number(curRes.rows[0].qty_ordered);

        if (type === 'IN') newAvail = +(newAvail + qty).toFixed(3);
        if (type === 'OUT') newAvail = Math.max(0, +(newAvail - qty).toFixed(3));
        if (type === 'ORDER') newOrdered = +(newOrdered + qty).toFixed(3);
        if (type === 'ADJUST') newAvail = +qty.toFixed(3);

        await client.query(
            `UPDATE product_variants
       SET qty_available = $1, qty_ordered = $2, last_count_date = CASE WHEN $3 = 'ADJUST' THEN CURRENT_DATE ELSE last_count_date END
       WHERE id = $4`,
            [newAvail, newOrdered, type, variantId]
        );

        await client.query(
            `INSERT INTO stock_movements (variant_id, movement_type, quantity, work_ref, note, user_id)
       VALUES ($1, $2, $3, $4, $5, NULL)`,
            [variantId, type, qty, work, note]
        );

        await client.query('COMMIT');
        res.json({ ok: true, qtyAvailable: newAvail, qtyOrdered: newOrdered });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Erro em POST /api/movements:', err);
        res.status(500).json({ error: 'Erro ao registar movimento na base de dados.' });
    } finally {
        client.release();
    }
});

app.post('/api/reset-demo', async (req, res) => {
    try {
        await pool.query('TRUNCATE TABLE stock_movements, product_variants, products, categories RESTART IDENTITY CASCADE');
        await ensureSeedData();
        res.json({ ok: true });
    } catch (err) {
        console.error('Erro em POST /api/reset-demo:', err);
        res.status(500).json({ error: 'Erro ao repor dados de demonstracao.' });
    }
});

app.get('/{*splat}', (req, res) => {
    res.sendFile(path.join(__dirname, 'stock_db.html'));
});


ensureSeedData()
    .then(() => {
        app.listen(PORT, () => {
            console.log(`Servidor ativo em http://localhost:${PORT}`);
        });
    })
    .catch((err) => {
        console.error('Falha ao inicializar base de dados:', err);
        process.exit(1);
    });
