/* Testes automáticos do Finança — rodam no GitHub antes de cada publicação
   (chamados pelo validar.py). Usam só dados fictícios: o repositório é público.
   Uso: node tests/run.js index.html */
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(process.argv[2] || 'index.html', 'utf8');

/* extrai uma função/objeto top-level do index.html pelo nome */
function grab(nome) {
  const marcas = ['function ' + nome + '(', 'const ' + nome + ' = '];
  let i = -1;
  for (const m of marcas) { i = src.indexOf(m); if (i >= 0) break; }
  if (i < 0) throw new Error('não achei ' + nome + ' no index.html');
  const j = src.indexOf('{', i);
  let d = 0, k = j;
  for (; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) break; } }
  let fim = k + 1;
  if (src[fim] === ';') fim++;
  return src.slice(i, fim);
}

global.window = {};
global.localStorage = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = v; } };
global.state = { contas: [{ id: 'itau', nome: 'Itaú' }], gastos: [] };
let n = 0; const uid = () => 'u' + (n++);
const codigo = ['parseValor', '_itauDataPdfParaISO', 'parserExtratoItau', '_ehPagamentoFaturaItau',
  '_matchPagamentoFatura', '_diasEntre', 'classificarLancamentosExtrato',
  'cancelarEstornosPareados', 'ajustarAnoPorHoje', 'parserSicoob', 'parserBTG'].map(grab).join('\n');
eval(codigo);
const SG = grab('SyncGuard').replace('const SyncGuard', 'global.SyncGuard');
eval(SG);

let ok = 0, falhas = 0;
const t = (cond, msg) => { if (cond) ok++; else { falhas++; console.log('FALHOU:', msg); } };
const perto = (a, b) => Math.abs(a - b) < 0.005;

/* ---------- Extrato Itaú · layout novo (nov/2026) ---------- */
{
  const txt = fs.readFileSync(path.join(__dirname, 'fixtures', 'itau-extrato-layout-2026-11.txt'), 'utf8');
  const r = parserExtratoItau(txt);
  const L = r.lancs;
  t(L.length === 13, 'itaú: 13 lançamentos (veio ' + L.length + ')');
  t(!L.some(l => !/[A-Za-z]/.test(l.descricaoOriginal)), 'itaú: saldo do dia não vira lançamento');
  t(!L.some(l => /AGENDADO/.test(l.descricaoOriginal)), 'itaú: PIX agendado fica fora');
  t(r.metaPeriodo.dataInicio === '2026-11-01' && r.metaPeriodo.dataFim === '2026-11-15', 'itaú: período lido apesar das letras soltas');
  const hotel = L.find(l => /HOTEL EXEMPLO/.test(l.descricaoOriginal));
  t(hotel && perto(hotel.valor, 488.72) && hotel.sinal === '-', 'itaú: descrição em 4 linhas com valor na última');
  t(L.some(l => /TRANSFERÊNCIA ENVIADA/.test(l.descricaoOriginal)), 'itaú: letra acentuada solta é colada (TRANSFERÊNCIA)');
  t(r.audit && r.audit.fecha === true, 'itaú: conciliação de saldo fecha ' + JSON.stringify(r.audit));
  classificarLancamentosExtrato(L, 'itau');
  const por = (re) => L.find(l => re.test(l.descricaoOriginal)) || {};
  t(por(/REND PAGO APLIC AUT APR/).tipo === 'ENTRADA_RENDIMENTO', 'itaú: rendimento com "ENTRADA" na frente');
  t(por(/APLICACAO COFRINHOS/).movAplicacao && por(/APLICACAO COFRINHOS/).excluir, 'itaú: aplicação ignorada por padrão');
  t(por(/^RESGATE/).excluir && por(/ESTORNO DE RESGATE/).excluir, 'itaú: resgate e estorno ignorados');
  t(por(/JOAO EXEMPLO TESTE/).transfPropria && por(/JOAO EXEMPLO TESTE/).excluir, 'itaú: transferência para o próprio titular ignorada');
  t(por(/FATURA ITAU PERSON/).tipo === 'PAGAMENTO_FATURA', 'itaú: débito da fatura reconhecido');
  t(por(/SEG TRANSACAO/).tipo === 'SAIDA_TARIFA', 'itaú: seguro de transação é tarifa');
  t(por(/TED RECEBIDA/).tipo === 'ENTRADA_RENDA' && !por(/TED RECEBIDA/).excluir, 'itaú: TED recebida é renda');
}
/* ---------- Extrato Itaú · layout antigo continua lido ---------- */
{
  const txt = ['período de visualização: 01/05/2026 até 31/05/2026',
    '19/05/2026 PIX TRANSF Sthefan19/05 -130,00', '12/05/2026 REND PAGO APLIC AUT MAIS 13,33',
    '12/05/2026 SALDO DO DIA 5.000,00', '30/04/2026 TED 756.5004.SAITGSOCIED 57.300,18'].join('\n');
  const r = parserExtratoItau(txt);
  t(r.lancs.length === 3, 'itaú antigo: 3 lançamentos (veio ' + r.lancs.length + ')');
  t(r.lancs[0].descricaoOriginal === 'PIX TRANSF Sthefan', 'itaú antigo: limpa data colada');
}
/* ---------- Estornos e ano das faturas ---------- */
{
  const L = [{ descricao: 'LOJA ABC', valor: 500 }, { descricao: 'MERCADO X', valor: 80 }, { descricao: 'LOJA ABC', valor: 500 }];
  let r = cancelarEstornosPareados(L, [{ descricao: 'ESTORNO LOJA ABC', valor: 500 }]);
  t(r.length === 2 && r.notasImport.length === 1, 'estorno pareado só uma vez');
  r = cancelarEstornosPareados(L, [{ descricao: 'LOJA ABC', valor: 499 }]); t(r.length === 3, 'valor diferente não anula');
  const y = new Date().getFullYear(), m = new Date().getMonth() + 1;
  const A = [{ data: `${y}-12-15`, ym: `${y}-12` }, { data: `${y}-01-02`, ym: `${y}-01` }];
  ajustarAnoPorHoje(A);
  t(m >= 12 ? A[0].data === `${y}-12-15` : A[0].data === `${y - 1}-12-15`, 'dezembro no futuro vira ano anterior');
  const txtS = ['05 NOV LOJA ABC BRASILIA R$ 150.00', '07 NOV MERCADO X R$ 80.00', '09 NOV ESTORNO LOJA ABC BRASILIA -R$ 150.00', '08 NOV PAGAMENTO FATURA -R$ 999.00'].join('\n');
  r = parserSicoob(txtS, null); t(r.length === 1 && r.notasImport.length === 1, 'sicoob: estorno pareado');
  const txtB = ['R$ 150,00 Loja Abc 05 Nov', 'R$ 80,00 Mercado X 07 Nov', '-R$ 150,00 Estorno Loja Abc 09 Nov'].join('\n');
  r = parserBTG(txtB, null); t(r.length === 1 && r[0].descricao.includes('Mercado'), 'btg: estorno pareado');
}
/* ---------- Sincronização: merge de 3 vias ---------- */
{
  const A = { _updatedAt: 100, gastos: [{ id: 'g1', valor: 10 }, { id: 'g2', valor: 20 }, { id: 'g3', valor: 30 }] };
  const base = SyncGuard.snapshot(A);
  const R = { _updatedAt: 500, _syncBaseTs: 100, gastos: [{ id: 'g1', valor: 11 }, { id: 'g2', valor: 20 }, { id: 'g4', valor: 40 }] };
  const Lv = { _updatedAt: 120, gastos: [{ id: 'g1', valor: 99 }, { id: 'g2', valor: 20 }, { id: 'g3', valor: 30 }] };
  let r = SyncGuard.merge(base, Lv, R);
  const g = Object.fromEntries(r.state.gastos.map(x => [x.id, x.valor]));
  t(g.g1 === 11, 'sync: conflito fica com a cópia gravada por último');
  t(!('g3' in g) && g.g4 === 40, 'sync: apagado no outro aparelho sai, novo entra');
  r = SyncGuard.merge(base, Object.assign({}, Lv, { _updatedAt: 900 }), R);
  t(r.state.gastos.find(x => x.id === 'g1').valor === 99, 'sync: aparelho mais recente vence');
  const atrasada = Object.assign({}, R, { _syncBaseTs: 50 });
  r = SyncGuard.merge(base, A, atrasada);
  t(r.state.gastos.some(x => x.id === 'g3'), 'sync: cópia atrasada não apaga nada');
  /* v0.84.0: a nuvem dividida por mês devolve os itens em outra ordem — não pode virar gravação de ida e volta */
  const L2 = { _updatedAt: 500, gastos: [{ id: 'g2', valor: 20 }, { id: 'g1', valor: 11 }, { id: 'g4', valor: 40 }] };
  r = SyncGuard.merge(SyncGuard.snapshot(R), L2, R);
  t(r.igualRemoto && r.igualLocal, 'sync: mesma lista em outra ordem é igual');
}

/* ---------- v0.85.0: lançamento dividido ---------- */
{
  eval(['_r2', '_temPartes', 'partesDoGasto', '_expandirGasto', 'gastosAn', '_colapsarPartes', '_partesLimpas',
    '_relGastoConta', 'relCalcCatSubcats', 'totaisCategoriaMes'].map(grab).join('\n'));
  global.isInvest = (c, s) => s === 'Investimentos';
  global._isInvestRuntime = (g) => !!g && (g.isInvest === true || isInvest(g.categoria, g.subcategoria));
  const merc = { id: 'm1', categoria: 'casa', subcategoria: 'Alimentação', nome: 'Supermercado', valor: 600, ym: '2026-11', data: '2026-11-20', pago: true,
    partes: [{ id: 'p1', valor: 180, categoria: 'tiago', subcategoria: 'Suplementos', nome: 'whey' }] };
  const outro = { id: 'o1', categoria: 'casa', subcategoria: 'Alimentação', nome: 'Padaria', valor: 50, ym: '2026-11', data: '2026-11-21', pago: true };
  state.gastos = [merc, outro];
  const ps = partesDoGasto(merc);
  t(ps.length === 2 && perto(ps[0].valor, 420) && ps[0].resto && perto(ps[1].valor, 180), 'dividido: restante 420 + parte 180');
  const an = gastosAn();
  t(an.length === 3 && perto(an.reduce((s, g) => s + g.valor, 0), 650), 'dividido: total intacto na lista analítica (650)');
  t(an.find(g => g.categoria === 'tiago')._parteDe === 'm1', 'dividido: parte aponta para o gasto original');
  t(perto(totaisCategoriaMes('casa', '2026-11').total, 470) && perto(totaisCategoriaMes('tiago', '2026-11').total, 180), 'dividido: Casa 470, Tiago 180');
  const sc = relCalcCatSubcats('tiago', '2026-11');
  t(sc.subcats.length === 1 && sc.subcats[0].nome === 'Suplementos' && perto(sc.total, 180), 'dividido: subcategoria da parte no relatório');
  t(state.gastos.length === 2 && perto(state.gastos[0].valor, 600), 'dividido: o lançamento original continua um só, de 600');
  const ext = _colapsarPartes(an.filter(g => ['casa', 'tiago'].indexOf(g.categoria) >= 0));
  t(ext.length === 2 && ext.some(g => g.id === 'm1' && perto(g.valor, 600) && g.partes), 'dividido: extrato com as duas pessoas mostra 1 linha de 600');
  const soCasa = _colapsarPartes(an.filter(g => g.categoria === 'casa'));
  t(soCasa.length === 2 && soCasa.some(g => g._parteDe === 'm1' && perto(g.valor, 420)), 'dividido: extrato só da Casa mostra o pedaço de 420');
  t(_partesLimpas([{ valor: 700, categoria: 'tiago', subcategoria: 'X' }], 600) === null, 'dividido: partes acima do total são recusadas');
  t(_partesLimpas([{ valor: 0, categoria: 'tiago' }], 600).length === 0, 'dividido: parte zerada é descartada');
  merc.valor = 150; /* total corrigido para menos que as partes: divisão ignorada, total nunca diverge */
  t(partesDoGasto(merc) === null && perto(gastosAn().reduce((s, g) => s + g.valor, 0), 200), 'dividido: partes inválidas não alteram o total');
  delete merc.partes; merc.valor = 600;
  t(gastosAn() === state.gastos, 'dividido: sem divisão a lista é a mesma (sem custo)');
}

/* ---------- v0.85.1 · fila do extrato: memória, duplicata e baixa só com confirmação ---------- */
{
  const stmt = (nome) => { const i = src.indexOf('const ' + nome + ' = '); if (i < 0) throw new Error('não achei ' + nome); return src.slice(i, src.indexOf(';\n', i) + 1); };
  const cod = ['ALIAS_PREFIXOS_REMOVIVEIS', 'ALIAS_STOPWORDS_EXTRATO', 'ALIAS_PREFIXOS_EXTRAS', 'EXTRATO_TOKENS_GENERICOS', 'EXTRATO_RE_TRANSFERENCIA'].map(stmt).join('\n') + '\n' +
    ['_ehStopExtrato', '_limparPrefixosExtrato', 'extrairChaveAlias', 'buscarAliasParaDescricao', '_diasEntre', '_membroNaDescricaoExtrato',
     '_afinidadeNomeExtrato', '_detectarPotencialMatch', 'dedupExtrato', 'detectarBaixasPendentes', 'nivelAliasSaida', 'aplicarAliasesExtrato',
     '_extratoFpBase', 'atribuirFpExtrato'].map(grab).join('\n');
  const F = eval('(function(){' + cod + '\nreturn { extrairChaveAlias, buscarAliasParaDescricao, _membroNaDescricaoExtrato, _afinidadeNomeExtrato, dedupExtrato, detectarBaixasPendentes, nivelAliasSaida, aplicarAliasesExtrato, atribuirFpExtrato }; })()');
  const antes = global.state;
  global.state = {
    members: { casa: { nome: 'Casa' }, ana: { nome: 'Ana' }, bruno: { nome: 'Bruno' }, tiago: { nome: 'Titular' } },
    contas: [{ id: 'itau' }], entradas: [],
    aliasItems: [
      { id: 'a1', chave: 'DÉBITO', categoria: 'casa', subcategoria: 'Alimentação', identificacao: 'Mercado Exemplo', contagemUso: 60 },
      { id: 'a2', chave: 'BRUNO', categoria: 'casa', subcategoria: 'Pet', contagemUso: 20 },
      { id: 'a3', chave: 'DIARISTA', categoria: 'casa', subcategoria: 'Diaristas', identificacao: 'Mercado - TRANSF', contagemUso: 12 },
      { id: 'a4', chave: 'DIARISTA', categoria: 'casa', subcategoria: 'Diaristas', valor: 700, contagemUso: 3 },
      { id: 'a6', chave: 'BRUNO', categoria: 'tiago', subcategoria: 'Transporte', valor: 100, contagemUso: 1 },
      { id: 'a7', chave: 'BRUNO', categoria: 'bruno', subcategoria: 'Alimentação', valor: 270, contagemUso: 1 },
      { id: 'a5', chave: 'PADARIA', categoria: 'casa', subcategoria: 'Alimentação', contagemUso: 1 }
    ],
    gastos: [
      { id: 'g1', nome: 'Unha', categoria: 'bruno', valor: 270, data: '2026-12-08', contaId: 'itau', pagamento: 'pix' },
      { id: 'g2', nome: 'Costureira', categoria: 'casa', valor: 100, data: '2026-12-03', contaId: 'itau', pagamento: 'pix' },
      { id: 'g3', nome: 'Motorista', categoria: 'casa', valor: 40, data: '2026-12-08', contaId: 'itau', pagamento: 'pix', extratoFp: 'itau|2026-12-05|40.00|-|PIX ENVIADO MOTORISTA EXEMPLO#1' },
      { id: 'g4', nome: 'Roupa', categoria: 'bruno', valor: 55, data: '2026-12-03', contaId: 'btg', pagamento: 'pix' },
      { id: 'g5', nome: 'Lanche', categoria: 'bruno', valor: 66, data: '2026-12-06', contaId: 'btg', pagamento: 'pix' },
      { id: 'p1', nome: 'Secretaria Hospital', categoria: 'tiago', valor: 40, data: '2026-12-25', ym: '2026-12', pago: false, isFixo: true, pagamento: 'pix' },
      { id: 'p2', nome: 'Aluguel', categoria: 'casa', valor: 9570, data: '2026-12-10', ym: '2026-12', pago: false, isFixo: true, pagamento: 'boleto' },
      { id: 'p3', nome: 'Professora Fulana', categoria: 'ana', valor: 1500, data: '2026-12-28', ym: '2026-12', pago: false, pagamento: 'pix' }
    ]
  };
  const mk = (data, desc, valor) => ({ dataISO: data, descricaoOriginal: desc, valor, sinal: '-', tipo: 'SAIDA_CONSUMO', excluir: false });
  t(F.extrairChaveAlias('COMPRA DÉBITO PADARIA EXEMPLO-LJ01') === 'PADARIA', 'memória: "COMPRA DÉBITO X" usa o nome da loja como chave (veio ' + F.extrairChaveAlias('COMPRA DÉBITO PADARIA EXEMPLO-LJ01') + ')');
  t(F.extrairChaveAlias('DÉBITO AUTOMÁTICO DA OPERADORA EXEMPLO 123') === 'OPERADORA', 'memória: débito automático pula o tipo');
  t(F.extrairChaveAlias('PAGAMENTO DE PIX QR CODE LOJA EXEMPLO S.A.') === 'LOJA EXEMPLO', 'memória: PIX QR Code pula o tipo');
  t(F.extrairChaveAlias('PAGAMENTO DE BOLETO EMPRESA EXEMPLO LTDA') === 'EMPRESA', 'memória: boleto pula o tipo');
  t(F.buscarAliasParaDescricao('COMPRA DÉBITO RESTAURANTE QUALQUER', null, 50) === null, 'memória: chave-lixo "DÉBITO" fica de quarentena');
  t(F._membroNaDescricaoExtrato('PIX ENVIADO BRUNO DE TAL EXEMPLO') === 'bruno', 'família: PIX para membro é reconhecido');
  t(F._membroNaDescricaoExtrato('COMPRA DÉBITO BRUNO LANCHES') === null, 'família: compra em loja com nome de pessoa não conta');

  const L = [
    mk('2026-12-08', 'PIX ENVIADO BRUNO DE TAL EXEMPLO', 270),   /* 0: já lançado à mão no mesmo dia */
    mk('2026-12-09', 'PIX ENVIADO BRUNO DE TAL EXEMPLO', 100),   /* 1: valor igual a gasto de outra pessoa, 6 dias antes */
    mk('2026-12-08', 'PIX ENVIADO BRUNO DE TAL EXEMPLO', 40),    /* 2: valor igual a pendente de OUTRA pessoa */
    mk('2026-12-05', 'PIX ENVIADO FULANO MOTORISTA', 40),        /* 3: valor igual a pendente, sem nome em comum */
    mk('2026-12-10', 'PAGAMENTO DE BOLETO IMOBILIARIA EXEMPLO', 9570), /* 4: só valor → pergunta */
    mk('2026-12-12', 'PIX ENVIADO DIARISTA EXEMPLO DA SILVA', 700),    /* 5: memória por valor, 3 usos */
    mk('2026-12-12', 'PIX ENVIADO DIARISTA EXEMPLO DA SILVA', 230),    /* 6: memória geral → sugestão */
    mk('2026-12-12', 'COMPRA DÉBITO PADARIA EXEMPLO-LJ01', 30),        /* 7: 1 uso → sugestão */
    mk('2026-12-20', 'PIX ENVIADO FULANA PROFESSORA', 1500)            /* 8: nome em comum → baixa sugerida forte */
  ];
  L.push(mk('2026-12-09', 'PIX ENVIADO BRUNO DE TAL EXEMPLO', 55));  /* 9: mesma pessoa, 6 dias antes → sem aviso */
  L.push(mk('2026-12-09', 'PIX ENVIADO BRUNO DE TAL EXEMPLO', 66));  /* 10: mesma pessoa, 3 dias antes → aviso */
  F.atribuirFpExtrato(L, 'itau');
  F.detectarBaixasPendentes(L, 'itau');
  F.dedupExtrato(L, 'itau');
  F.aplicarAliasesExtrato(L);
  t(!L.some(l => l.excluir), 'fila: nada é ignorado sozinho por coincidência de valor');
  t(L[0].potencialMatch && L[0].potencialMatch.confianca === 'alta', 'duplicata: mesmo valor, conta e dia vira pergunta');
  t(!L[1].potencialMatch, 'duplicata: valor igual em outro dia, sem nome nem pessoa em comum, não é marcado');
  t(!L[9].potencialMatch, 'duplicata: valor igual há 6 dias não gera aviso, mesmo com a mesma pessoa');
  t(L[10].potencialMatch && L[10].potencialMatch.confianca === 'media', 'duplicata: valor igual há 3 dias com a mesma pessoa gera aviso');
  t(!L[2].baixaFixo, 'baixa: PIX para um filho não dá baixa em conta pendente de outra pessoa');
  t(!L[2].potencialMatch, 'duplicata: gasto que veio de outra linha do extrato não conta como duplicata');
  t(L[3].baixaFixo && L[3].baixaFixo.semNome === true && !L[3].baixaFixo.confirmada, 'baixa: só valor igual vira pergunta, não baixa direta');
  t(L[4].baixaFixo && L[4].baixaFixo.semNome === true, 'baixa: boleto de mesmo valor é sugerido para confirmar');
  t(L[8].baixaFixo && !L[8].baixaFixo.semNome && L[8].baixaFixo.gastoId === 'p3', 'baixa: nome em comum reconhece a conta');
  t(L[2].aliasSugerido && L[2].aliasSugerido.categoria === 'bruno' && L[2].aliasSugerido.nivel === 'sugestao' && L[2].aliasSugerido.subcategoria === 'a classificar', 'família: PIX para membro sugere a pessoa, ignora a memória geral do nome');
  t(L[1].aliasSugerido && L[1].aliasSugerido.categoria === 'bruno' && L[1].aliasSugerido.porMembro === true, 'família: memória por valor de outra pessoa com 1 uso não vence a pessoa do PIX');
  t(L[0].aliasSugerido && L[0].aliasSugerido.categoria === 'bruno' && L[0].aliasSugerido.subcategoria === 'Alimentação', 'família: memória por valor da própria pessoa é mantida');
  t(L[5].aliasSugerido && L[5].aliasSugerido.nivel === 'auto' && L[5].aliasSugerido.subcategoria === 'Diaristas', 'memória: PIX de valor exato com 3 usos é automático');
  t(L[6].aliasSugerido && L[6].aliasSugerido.nivel === 'sugestao' && L[6].aliasSugerido.identificacao === null, 'memória: PIX de outro valor é só sugestão e não herda o nome');
  t(L[7].aliasSugerido && L[7].aliasSugerido.nivel === 'sugestao', 'memória: compra com menos de 3 usos é só sugestão');
  global.state = antes;
}
/* ---------- v0.85.1 · conciliação com lançamentos do dia ainda sem saldo ---------- */
{
  const txt = ['JOAO EXEMPLO TESTE', 'Período de visualizaç ã o: 04/12/2026 até 11/12/2026', 'Lançamentos futuros', 'Saídas futuras',
    '01/01/2027   PIX AGENDADO   FULANA DE TAL   -400,00', 'Lançamentos',
    '10/12/2026   ESTORNO DE COMPRA', 'DÉBITO', 'LOJA EXEMPLO   356,69',
    '10/12/2026   PIX ENVIADO   BELTRANO EXEMPLO   -300,00',
    '09/12/2026   1.000,00', '09/12/2026   COMPRA DÉBITO   LOJA EXEMPLO   -200,00',
    '08/12/2026   1.200,00', 'Posição consolidada'].join('\n');
  const r = parserExtratoItau(txt);
  t(r.lancs.length === 3, 'itaú: lançamentos do dia sem saldo continuam lidos (veio ' + r.lancs.length + ')');
  t(r.audit && r.audit.fecha === true && r.audit.semSaldoDoDia === 2, 'itaú: conciliação ignora o dia ainda sem saldo ' + JSON.stringify(r.audit));
}

/* ---------- v0.86.0 · compra de cartão lançada à mão ---------- */
{
  eval(['ymAdd', 'dataToYM', 'ymFaturaDaCompra', 'obterDataVencimentoFatura', 'calcularTotalFatura', 'buscarPagamentoFatura',
    'recalcularPagamentoFatura', 'acharCompraManualCartao', 'juntarCompraManualComFatura', 'migrarComprasManuaisCartao'].map(grab).join('\n'));
  /* fechamento antes do vencimento no mesmo mês (fecha 12, vence 20) */
  const cA = { id: 'cA', vencimento: 20, fechamento: 12 };
  t(ymFaturaDaCompra(cA, '2026-12-11') === '2026-12', 'fatura: compra antes do fechamento entra na fatura do mês');
  t(ymFaturaDaCompra(cA, '2026-12-12') === '2027-01', 'fatura: compra no dia do fechamento vai para a seguinte');
  /* fechamento no fim do mês, vencimento no começo do seguinte (fecha 28, vence 5) */
  const cB = { id: 'cB', vencimento: 5, fechamento: 28 };
  t(ymFaturaDaCompra(cB, '2026-12-12') === '2027-01', 'fatura: fecha 28 / vence 5 — compra de 12/12 cai em janeiro');
  t(ymFaturaDaCompra(cB, '2026-12-29') === '2027-02', 'fatura: fecha 28 / vence 5 — compra de 29/12 cai em fevereiro');
  t(ymFaturaDaCompra({ vencimento: 10, fechamento: 31 }, '2027-02-27') === '2027-03', 'fatura: fechamento 31 em mês curto');
  t(ymFaturaDaCompra({ vencimento: 15 }, '2026-12-12') === '2027-01', 'fatura: sem fechamento cadastrado usa 7 dias antes do vencimento');
  t(obterDataVencimentoFatura(cB, '2027-01') === '2027-01-05', 'fatura: data de vencimento');

  const antes = global.state;
  global.state = { cards: [cB], gastos: [
    { id: 'm1', pagamento: 'cartao', cardId: 'cB', valor: 150, data: '2027-01-05', ym: '2027-01', dataCompra: '2026-12-12', isCompraManualCartao: true, pago: false, categoria: 'casa', subcategoria: 'Casa', nome: 'Loja Exemplo' },
    { id: 'm2', pagamento: 'cartao', cardId: 'cB', valor: 80, data: '2027-01-05', ym: '2027-01', dataCompra: '2026-12-12', isCompraManualCartao: true, pago: false },
    { id: 'x1', pagamento: 'cartao', cardId: 'cB', valor: 150, data: '2027-01-05', ym: '2027-01', dataCompra: '2026-12-12', descricaoBruta: 'OUTRA', pago: true }
  ] };
  const usados = new Set();
  const a1 = acharCompraManualCartao({ valor: 150, data: '2026-12-13' }, 'cB', usados);
  t(a1 && a1.id === 'm1', 'juntar: acha a compra à mão por cartão + valor + data até 3 dias');
  t(acharCompraManualCartao({ valor: 150, data: '2026-12-17' }, 'cB', usados) === null, 'juntar: mais de 3 dias não casa');
  t(acharCompraManualCartao({ valor: 150.5, data: '2026-12-12' }, 'cB', usados) === null, 'juntar: valor diferente não casa');
  t(acharCompraManualCartao({ valor: 150, data: '2026-12-12' }, 'outro', usados) === null, 'juntar: outro cartão não casa');
  usados.add('m1');
  t(acharCompraManualCartao({ valor: 150, data: '2026-12-12' }, 'cB', usados) === null, 'juntar: a mesma compra à mão não casa duas vezes');
  juntarCompraManualComFatura(a1, { valor: 150, data: '2026-12-13', descricaoBruta: 'LOJA EXEMPLO SP', descricao: 'Loja' }, '2027-01-05');
  t(a1.pago === true && !a1.isCompraManualCartao && a1.descricaoBruta === 'LOJA EXEMPLO SP' && a1.dataCompra === '2026-12-13' && a1.categoria === 'casa',
    'juntar: vira o lançamento real e mantém a classificação feita à mão');
  t(state.gastos.length === 3 && perto(calcularTotalFatura('cB', '2027-01'), 380), 'juntar: nada duplicado no total da fatura');

  /* migração dos lançados pelo modelo antigo */
  global.state = { cards: [cB], gastos: [
    { id: 'a', pagamento: 'cartao', cardId: 'cB', valor: 100, data: '2026-12-12', ym: '2026-12', pago: true, dataPagamento: '2026-12-12' },
    { id: 'b', pagamento: 'cartao', cardId: 'cB', valor: 50, data: '2026-11-20', ym: '2026-11', pago: true },                       /* antes de dez/26: não mexe */
    { id: 'c', pagamento: 'cartao', cardId: 'cB', valor: 70, data: '2026-12-05', ym: '2026-12', descricaoBruta: 'IMPORTADO', dataCompra: '2026-11-10', pago: true },
    { id: 'd', pagamento: 'cartao', cardId: 'cB', valor: 30, data: '2026-12-10', ym: '2026-12', isFixo: true, pago: true },
    { id: 'e', pagamento: 'debito', contaId: 'itau', valor: 20, data: '2026-12-12', ym: '2026-12', pago: true },
    { id: 'p', isPagamentoFatura: true, faturaCardId: 'cB', faturaYm: '2026-12', cardId: null, valor: 200, data: '2026-12-05', ym: '2026-12', pago: true }
  ] };
  t(migrarComprasManuaisCartao() === 1, 'migração: move só a compra avulsa lançada à mão de dez/26 em diante');
  const ga = state.gastos.find(g => g.id === 'a');
  t(ga.ym === '2027-01' && ga.data === '2027-01-05' && ga.dataCompra === '2026-12-12' && ga.pago === false && ga.isCompraManualCartao === true, 'migração: vai para a fatura de janeiro como "aguarda fatura"');
  t(perto(state.gastos.find(g => g.id === 'p').valor, 100), 'migração: pagamento da fatura de dezembro é recalculado sem a compra');
  t(migrarComprasManuaisCartao() === 0, 'migração: rodar de novo não muda nada');
  global.state = antes;
}

/* ---------- v0.86.0 · gasto dividido por inteiro ---------- */
{
  eval(['_r2', '_partePrincipalSeCobreTudo'].map(n => { try { return grab(n); } catch (e) { return ''; } }).join('\n'));
  const bud = { valor: 60, categoria: 'casa', subcategoria: 'Pet', nome: 'remédio' };
  const eu = { valor: 90.5, categoria: 'tiago', subcategoria: 'Saúde', nome: 'pessoal' };
  const pp = _partePrincipalSeCobreTudo([bud, eu], 150.5);
  t(pp && pp.categoria === 'tiago' && pp.subcategoria === 'Saúde', 'divisão: partes somam o total — vale a maior parte');
  t(_partePrincipalSeCobreTudo([bud], 150.5) === null, 'divisão: sobrou restante — o gasto total ainda precisa de classificação');
  t(_partePrincipalSeCobreTudo([bud, { valor: 90.5, categoria: 'tiago', subcategoria: '' }], 150.5) === null, 'divisão: parte sem tipo de gasto não conta');
  t(_partePrincipalSeCobreTudo([], 10) === null && _partePrincipalSeCobreTudo(null, 10) === null, 'divisão: sem partes');
}

console.log(`testes: ${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
