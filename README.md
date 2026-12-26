# FEP Rotation

App web para iPad e telemóvel que controla o tempo efetivo, as substituições e as rotações de um jogo de futsal. Instala-se por um link, funciona sem Internet e guarda os dados só no dispositivo.

## Instalar

1. Abre o link da app no **Safari**.
2. Toca em **Partilhar** e depois em **Adicionar ao ecrã principal**.
3. Abre a app pelo novo ícone, uma vez com Internet. A partir daí funciona offline.

No Android, usa o Chrome e escolhe **Instalar app**.

Cria as equipas só depois de instalar: no iPad, o que for criado no Safari não passa para a app instalada.

## Importar uma equipa do Excel

Em **Equipas > Importar Excel**, obtém o modelo, preenche-o e escolhe-o. As fotografias podem ir no próprio Excel, na coluna Foto. Antes de guardar, a app mostra a lista e indica as linhas com problemas. Se a equipa já existir, atualiza os jogadores com o mesmo número e não apaga ninguém.

O modelo é gerado por `scripts/template.py`.

## Durante o jogo

| Para | Faz |
|---|---|
| Substituir | Arrasta quem entra para cima de quem sai, ou o contrário. Também dá com dois toques |
| Trocar vários | **Múltipla**, toca em quem sai e em quem entra, **Trocar** |
| Guarda-redes avançado | Arrasta o jogador de campo para cima do guarda-redes. O cartão mostra **GR** |
| Mudar posições | Arrasta dentro do campo, ou usa **Estrutura** |
| Iniciar e parar | Toca no relógio ou no botão grande. Com teclado, barra de espaço |
| Acertar o relógio | Toca em **±** |
| Anular | **Anular**, ou Z no teclado |
| Golo | Toca no nome da equipa, na faixa por baixo do relógio. Nos nossos, escolhe quem marcou |
| Falta, desconto de tempo | Toca em **Faltas** ou **Desconto** na equipa certa. À 5.ª falta o botão fica amarelo |
| Expulsão do adversário | **Expulsão**, do lado dele |
| Expulsão ou inferioridade | Toca no jogador em campo e escolhe. Depois de uma expulsão, o lugar vazio conta os 2 minutos |
| Virar o campo | **Estrutura > Virar o campo**. Na 2.ª parte vira sozinho |
| Mudar os limites das cores | Botão com o amarelo e o vermelho, ou **Definições**. De origem: amarelo aos 2 minutos seguidos em campo, vermelho aos 3 |
| Corrigir ou inserir uma substituição | **Histórico** |

### Expulsões

Os 2 minutos contam só com o relógio a andar e passam de uma parte para a outra. Cada expulso tem a sua contagem. Um golo de quem tem mais jogadores termina a contagem mais antiga do outro lado, e só essa; em igualdade (4x4, 3x3), ou se marcar quem tem menos, nada muda. Um suplente expulso não reduz a equipa. Fonte: Leis do Jogo de Futsal 2025/26, Lei 3.

## Dados

Em **Definições > Guardar cópia** fica tudo num ficheiro: equipas, fotografias e jogos. Faz uma cópia depois de cada jogo. Apagar a app do ecrã principal apaga os dados.

## Desenvolvimento

    npm install
    npm test                  # motor e regras
    npm run build             # gera dist/
    node tests/ui.mjs         # percurso com toque no Chrome
    node tests/webkit.mjs     # percurso no WebKit (Linux, com xvfb-run)

`docs/` é a versão publicada (cópia de `dist/`). `tests/swift-reference.json` tem jogos aleatórios calculados pelo motor da versão nativa em Swift; os resultados têm de ser iguais.

## Limitações

- Testada em Chrome e WebKit no computador; falta usá-la num iPad real.
- O iPad pode fechar a app em segundo plano. Ao reabrir, pede o tempo do marcador oficial.
- O rosto é enquadrado à mão. Não há resposta tátil.
- O XML segue o formato do manual do Sportscode, mas ainda não foi importado no programa.
