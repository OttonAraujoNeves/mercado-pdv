# 🛒 Mercado PDV — Varejo & Atacado

Sistema de ponto de venda (PDV) para mercado varejista e atacadista, com balança,
leitor de código de barras e pagamentos em dinheiro, cartão e PIX.
Feito 100% em HTML + CSS + JavaScript puro — **sem instalação, sem dependências**.

## ▶️ Como executar

**Opção 1 (mais simples):** dê dois cliques em `index.html` — abre direto no navegador.

**Opção 2 (com servidor local, necessário só para a leitura por câmera):**

```
cd mercado
npx serve .        # ou: python -m http.server 8000
```

Os dados (estoque, vendas, ajustes) ficam salvos no `localStorage` do navegador.

## ✨ Funcionalidades

- **Varejo & Atacado** — todo produto tem dois preços. O preço de atacado entra
  automaticamente quando a quantidade atinge o mínimo do produto (ex.: 6+ un),
  ou para a venda inteira ativando o modo **📦 Atacado** (F9).
- **Balança** — produtos vendidos por kg abrem uma balança simulada (com peso
  manual opcional). Também lê **etiquetas de balança** com peso embutido no código.
- **Leitor de código de barras** — leitores USB funcionam direto (o código cai
  no campo de busca em qualquer lugar da tela do caixa). Há também um
  **🧪 simulador de leitor** e leitura por **📷 câmera** (Chrome/Edge, via servidor local).
- **Pagamentos** — Dinheiro (com troco), Cartão (débito/crédito com parcelas) e
  **PIX de dois jeitos**: QR Code na tela (payload EMV real + copia-e-cola) ou
  maquininha por aproximação. Aceita **pagamento misto** (parte em cada forma).
- **Estoque generoso** — ~80 produtos em 10 categorias, com centenas/milhares de
  unidades para testar à vontade. Cadastro, edição e exclusão de produtos.
- **Histórico de vendas** — resumo do dia (faturamento, ticket médio) e reimpressão de cupom.
- **Cupom não fiscal** — com impressão formatada para bobina de 76mm.

## ⌨️ Atalhos

| Tecla | Ação |
|---|---|
| `F2` | Abrir pagamento |
| `F4` | Cancelar venda |
| `F6` | Focar busca / código |
| `F9` | Alternar Varejo ⇄ Atacado |
| `1`–`4` | Escolher forma de pagamento |
| `Enter` | Confirmar (busca, balança, dinheiro) |
| `Esc` | Voltar / fechar |

## 🏷️ Códigos para teste

Use o botão **🧪 Leitor** no caixa para ver/bipar todos os códigos. Exemplos:

- **EAN-13 (unidade):** cada produto tem um código tipo `7891000000342` (Arroz 5kg).
- **Etiqueta de balança (peso embutido):** formato `2` + código do produto (6 díg.)
  + peso em gramas (5 díg.) + dígito verificador.
  Ex.: `2100001007508` → produto `100001` (Banana Prata) com **0,750 kg**.

Digitar o código no campo de busca + `Enter` equivale a bipar.

## ⚠️ Observações

- O QR Code PIX usa o formato oficial (BR Code/EMV com CRC16), mas a chave é
  fictícia — configure a sua em **⚙️ Ajustes** se quiser testar com um app de banco.
- É um sistema de demonstração: não emite documento fiscal e não processa
  pagamentos reais.
- Para zerar tudo: **Estoque → ♻️ Restaurar demo**.
