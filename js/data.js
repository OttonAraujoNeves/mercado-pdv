/* ============================================================
   Mercado PDV — Dados de demonstração (produtos + categorias)
   ============================================================ */
'use strict';

const CATEGORIES = [
  { id: 'hortifruti', label: 'Hortifruti', emoji: '🥦' },
  { id: 'acougue',    label: 'Açougue',    emoji: '🥩' },
  { id: 'padaria',    label: 'Padaria',    emoji: '🥖' },
  { id: 'frios',      label: 'Frios & Laticínios', emoji: '🧀' },
  { id: 'mercearia',  label: 'Mercearia',  emoji: '🛒' },
  { id: 'bebidas',    label: 'Bebidas',    emoji: '🥤' },
  { id: 'congelados', label: 'Congelados', emoji: '❄️' },
  { id: 'limpeza',    label: 'Limpeza',    emoji: '🧴' },
  { id: 'higiene',    label: 'Higiene',    emoji: '🧼' },
  { id: 'doces',      label: 'Doces',      emoji: '🍬' },
];

/* Dígito verificador EAN-13 a partir dos 12 primeiros dígitos */
function ean13(base12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += (+base12[i]) * (i % 2 === 0 ? 1 : 3);
  return base12 + ((10 - (sum % 10)) % 10);
}

/* Etiqueta de balança: 2 + código(6) + peso em gramas(5) + DV  →  13 dígitos */
function balanceCode(code6, grams) {
  const base = '2' + String(code6).padStart(6, '0') + String(Math.round(grams)).padStart(5, '0');
  return ean13(base);
}

function seedProducts() {
  const list = [];
  let id = 0;
  // P(nome, categoria, unidade, preço varejo, preço atacado, qtd mín atacado, estoque, emoji)
  const P = (name, cat, unit, price, priceAta, minAta, stock, emoji) => {
    id++;
    const kg = unit === 'kg';
    list.push({
      id,
      code: kg ? 100000 + id : id,                                  // kg: código de balança (6 díg.) | un: SKU
      barcode: kg ? null : ean13('789100' + String(id).padStart(6, '0')),
      name, cat, unit,
      price, priceAta, minAta,
      stock, emoji: emoji || '',
    });
  };

  /* ---------------- Hortifruti ---------------- */
  P('Banana Prata',            'hortifruti', 'kg', 7.99,  6.49,  5,  180, '🍌');
  P('Maçã Gala',               'hortifruti', 'kg', 9.98,  8.49,  5,  150, '🍎');
  P('Laranja Pera',            'hortifruti', 'kg', 4.99,  3.99, 10,  220, '🍊');
  P('Mamão Papaya',            'hortifruti', 'kg', 6.99,  5.79,  5,   90, '🥭');
  P('Tomate Italiano',         'hortifruti', 'kg', 8.99,  7.29,  5,  160, '🍅');
  P('Cebola Nacional',         'hortifruti', 'kg', 5.49,  4.39, 10,  200, '🧅');
  P('Batata Lavada',           'hortifruti', 'kg', 5.99,  4.79, 10,  260, '🥔');
  P('Cenoura',                 'hortifruti', 'kg', 4.49,  3.59, 10,  140, '🥕');
  P('Limão Tahiti',            'hortifruti', 'kg', 3.99,  2.99, 10,  120, '🍋');
  P('Alho Nacional',           'hortifruti', 'kg', 29.90, 24.90, 3,   40, '🧄');
  P('Uva Thompson sem Semente','hortifruti', 'kg', 15.90, 13.49, 5,   70, '🍇');
  P('Alface Crespa',           'hortifruti', 'un', 3.49,  2.79, 12,   80, '🥬');

  /* ---------------- Açougue ---------------- */
  P('Patinho Bovino',          'acougue', 'kg', 39.90, 34.90, 10, 120, '🥩');
  P('Coxão Mole',              'acougue', 'kg', 42.90, 37.90, 10, 110, '🥩');
  P('Picanha Bovina',          'acougue', 'kg', 79.90, 69.90, 10,  60, '🥩');
  P('Carne Moída de Primeira', 'acougue', 'kg', 32.90, 28.90, 10, 150, '🥩');
  P('Frango Inteiro Congelado','acougue', 'kg', 12.90, 10.90, 15, 300, '🍗');
  P('Peito de Frango',         'acougue', 'kg', 18.90, 15.90, 15, 250, '🍗');
  P('Linguiça Toscana',        'acougue', 'kg', 24.90, 21.40, 10, 130, '🌭');
  P('Costela Suína',           'acougue', 'kg', 22.90, 19.90, 10,  90, '🥓');

  /* ---------------- Padaria ---------------- */
  P('Pão Francês',                  'padaria', 'kg', 16.90, 14.90,  5,  60, '🥖');
  P('Pão de Forma Tradicional 500g','padaria', 'un', 8.49,  6.99, 10, 240, '🍞');
  P('Bolo de Chocolate',            'padaria', 'un', 19.90, 17.50,  6,  35, '🍰');
  P('Pão de Queijo Congelado 1kg',  'padaria', 'un', 24.90, 21.90,  6,  80, '🧀');

  /* ---------------- Frios & Laticínios ---------------- */
  P('Queijo Mussarela Fatiado', 'frios', 'kg', 44.90, 39.90,  5,   85, '🧀');
  P('Presunto Cozido Fatiado',  'frios', 'kg', 29.90, 25.90,  5,   70, '🍖');
  P('Leite Integral 1L',        'frios', 'un', 5.79,  4.89, 12, 1200, '🥛');
  P('Manteiga com Sal 200g',    'frios', 'un', 12.90, 10.90, 12,  160, '🧈');
  P('Requeijão Cremoso 200g',   'frios', 'un', 7.99,  6.59, 12,  190, '🥣');
  P('Iogurte Natural 170g',     'frios', 'un', 3.49,  2.79, 24,  300, '🥛');
  P('Ovos Brancos Dúzia',       'frios', 'un', 12.98, 10.98, 15,  400, '🥚');
  P('Creme de Leite 200g',      'frios', 'un', 3.29,  2.69, 27,  500, '🥛');
  P('Leite Condensado 395g',    'frios', 'un', 7.49,  6.29, 24,  450, '🥫');

  /* ---------------- Mercearia ---------------- */
  P('Arroz Branco Tipo 1 5kg',       'mercearia', 'un', 27.90, 24.50,  6,  800, '🍚');
  P('Feijão Carioca 1kg',            'mercearia', 'un', 8.99,  7.49, 10,  900, '🫘');
  P('Açúcar Refinado 1kg',           'mercearia', 'un', 5.29,  4.39, 10,  700, '🧂');
  P('Café Torrado e Moído 500g',     'mercearia', 'un', 18.90, 16.40, 12,  600, '☕');
  P('Óleo de Soja 900ml',            'mercearia', 'un', 7.79,  6.59, 20, 1000, '🫗');
  P('Macarrão Espaguete 500g',       'mercearia', 'un', 4.99,  3.99, 20,  850, '🍝');
  P('Molho de Tomate 340g',          'mercearia', 'un', 3.49,  2.79, 24,  950, '🥫');
  P('Farinha de Trigo 1kg',          'mercearia', 'un', 6.49,  5.29, 10,  400, '🌾');
  P('Farinha de Mandioca 500g',      'mercearia', 'un', 5.99,  4.99, 10,  220, '🌾');
  P('Sal Refinado 1kg',              'mercearia', 'un', 2.99,  2.29, 20,  500, '🧂');
  P('Biscoito Recheado Chocolate',   'mercearia', 'un', 3.99,  3.19, 20, 1100, '🍪');
  P('Biscoito Cream Cracker',        'mercearia', 'un', 4.49,  3.59, 20,  800, '🍪');
  P('Atum em Lata 170g',             'mercearia', 'un', 9.98,  8.49, 12,  350, '🐟');
  P('Sardinha em Lata 125g',         'mercearia', 'un', 6.49,  5.39, 12,  420, '🐟');
  P('Milho Verde em Lata 170g',      'mercearia', 'un', 3.99,  3.19, 24,  600, '🌽');
  P('Achocolatado em Pó 400g',       'mercearia', 'un', 9.49,  7.99, 12,  380, '🍫');
  P('Cereal Matinal 300g',           'mercearia', 'un', 12.90, 10.90,  8,  240, '🥣');

  /* ---------------- Bebidas ---------------- */
  P('Refrigerante Cola 2L',          'bebidas', 'un', 9.99,  8.49,  6,  700, '🥤');
  P('Refrigerante Guaraná 2L',       'bebidas', 'un', 8.49,  6.99,  6,  650, '🥤');
  P('Água Mineral 500ml',            'bebidas', 'un', 2.49,  1.79, 12, 2000, '💧');
  P('Água Mineral 1,5L',             'bebidas', 'un', 3.99,  2.99, 12, 1200, '💧');
  P('Suco de Laranja Integral 1L',   'bebidas', 'un', 11.90, 9.90, 12,  300, '🧃');
  P('Cerveja Pilsen Lata 350ml',     'bebidas', 'un', 4.29,  3.49, 12, 2400, '🍺');
  P('Vinho Tinto Seco 750ml',        'bebidas', 'un', 29.90, 24.90,  6,  150, '🍷');
  P('Energético 250ml',              'bebidas', 'un', 7.99,  6.49, 12,  480, '⚡');

  /* ---------------- Congelados ---------------- */
  P('Pizza Congelada Calabresa',     'congelados', 'un', 15.90, 13.50, 6, 200, '🍕');
  P('Lasanha Bolonhesa 600g',        'congelados', 'un', 14.90, 12.60, 6, 180, '🍝');
  P('Sorvete Napolitano 2L',         'congelados', 'un', 22.90, 19.50, 4, 140, '🍨');
  P('Batata Palito Congelada 1kg',   'congelados', 'un', 13.90, 11.80, 8, 260, '🍟');

  /* ---------------- Limpeza ---------------- */
  P('Detergente Neutro 500ml',   'limpeza', 'un', 2.79,  2.19, 24, 900, '🧴');
  P('Sabão em Pó 1kg',           'limpeza', 'un', 14.90, 12.70, 10, 500, '🧺');
  P('Água Sanitária 1L',         'limpeza', 'un', 3.99,  3.19, 12, 700, '🧴');
  P('Amaciante de Roupas 2L',    'limpeza', 'un', 16.90, 14.40,  6, 320, '🧴');
  P('Desinfetante Lavanda 500ml','limpeza', 'un', 4.49,  3.59, 12, 550, '🧴');
  P('Esponja Multiuso 4un',      'limpeza', 'un', 5.99,  4.79, 12, 400, '🧽');
  P('Papel Toalha 2 Rolos',      'limpeza', 'un', 6.99,  5.69, 12, 380, '🧻');

  /* ---------------- Higiene ---------------- */
  P('Papel Higiênico 12 Rolos',    'higiene', 'un', 21.90, 18.90,  8, 420, '🧻');
  P('Creme Dental 90g',            'higiene', 'un', 4.99,  3.99, 12, 600, '🪥');
  P('Sabonete em Barra 85g',       'higiene', 'un', 2.99,  2.39, 24, 800, '🧼');
  P('Shampoo 350ml',               'higiene', 'un', 15.90, 13.50, 12, 350, '🧴');
  P('Desodorante Aerossol 150ml',  'higiene', 'un', 13.90, 11.80, 12, 400, '🧴');

  /* ---------------- Doces ---------------- */
  P('Chocolate ao Leite 90g',      'doces', 'un', 6.99, 5.59, 12,  700, '🍫');
  P('Bala de Frutas 600g',         'doces', 'un', 9.90, 8.20, 10,  250, '🍬');
  P('Chiclete de Menta',           'doces', 'un', 1.99, 1.59, 30, 1000, '🍬');
  P('Pipoca para Micro-ondas',     'doces', 'un', 3.49, 2.79, 20,  450, '🍿');
  P('Gelatina de Morango 20g',     'doces', 'un', 1.89, 1.49, 30,  800, '🍮');

  return list;
}

const DEFAULT_SETTINGS = {
  store: 'Mercado Estrela',
  cnpj: '12.345.678/0001-90',
  city: 'São Paulo',
  pixKey: 'pix@mercadoestrela.com.br',
  sound: true,
};
