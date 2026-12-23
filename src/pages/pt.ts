import type { PageText } from './pages.ts';

export const pt: PageText = {
  title: 'Dachshot · Junte capturas de tela em uma imagem longa, grátis',
  description: 'Junta capturas de tela que se sobrepõem, uma gravação de tela ou qualquer janela que você role em uma só imagem longa, no navegador. Grátis, sem marca d’água e sem enviar nada.',
  promise: 'Grátis e de código aberto. Nada é enviado.',
  how: 'Como funciona',
  steps: [
    ['Capture a tela enquanto rola', 'Deixe cerca de um quarto da última captura aparecer de novo na próxima. Uma gravação de tela também serve. No computador, basta rolar: o Dachshot captura a janela.'],
    ['Inclua todas de uma vez', 'A ordem não importa. O Dachshot descobre, une o que se encaixa e deixa só uma das barras repetidas.'],
    ['Corte, oculte e salve', 'Tire o que ninguém precisa ver, oculte nomes e fotos de perfil com um toque e salve em PNG, JPEG ou PDF.'],
  ],
  questions: 'Perguntas frequentes',
  answers: [
    ['Como faço uma captura longa no iPhone?', 'O iPhone só captura a página inteira em alguns aplicativos, como o Safari. Para conversas e quase todos os outros, faça várias capturas que se sobreponham, ou grave a tela enquanto rola, e inclua aqui.'],
    ['Como faço uma captura com rolagem no Windows ou no Mac?', 'Clique em “Capturar uma janela”, escolha a janela e role até o fim. Funciona com qualquer programa, porque o navegador mostra a janela ao Dachshot como em uma chamada de vídeo. O que ele vê não sai do seu computador. Se uma parte passou rápido demais, capture só essa parte de novo.'],
    ['Minhas imagens são enviadas?', 'Não. Tudo acontece no seu aparelho. Esta página não pode se conectar a nenhum servidor, então não conseguiria enviar nem por engano. Ative o modo avião e teste.'],
    ['Perco meu trabalho se o celular fechar a página?', 'Não. Enquanto a aba existir, você continua de onde parou. A cópia é criptografada, fica no seu aparelho e desaparece junto com a aba.'],
    ['Custa alguma coisa?', 'Não. Não há anúncios, cadastro, marca d’água nem limite de capturas. O código-fonte é aberto.'],
    ['E se eu pulei uma parte?', 'Aparece um vão naquele ponto, e a imagem salva também mostra. Quando o Dachshot não tem certeza, ele pede que você olhe.'],
    ['Dá para ocultar os nomes de uma conversa?', 'Sim. Um botão oculta todas as fotos de perfil, os nomes e o título da conversa. Também funciona com comentários na web, mas ali escapam mais. Toque em qualquer outra coisa, e tudo o que for idêntico também é oculto. Confira o resultado antes de compartilhar.'],
    ['Funciona com tabelas largas e calendários?', 'Sim. Role para o lado enquanto faz as capturas, e elas são unidas da esquerda para a direita. Também dá para colocar lado a lado imagens que não têm nada em comum.'],
    ['Posso recortar as capturas à mão no computador?', 'Sim. Não faz mal se o recorte ficar cada vez um pouco mais largo ou mais para o lado. O Dachshot alinha as imagens e mantém o que todas mostram. Só o zoom precisa ser sempre o mesmo.'],
    ['Por que uma imagem longa fica borrada no WhatsApp?', 'Muitos aplicativos de mensagem reduzem imagens altas. Envie um PDF ou salve o resultado em várias imagens.'],
    ['Dá para capturar uma página web inteira pelo terminal?', 'Sim. O Dachshot também é um comando para Node. Ele abre a página no seu Chrome, rola até o fim, mesmo que só uma conversa dentro da página role, e salva uma única imagem longa. Faz o mesmo com aplicativos Android e mostra a página inteira a agentes de IA. Está em github.com/cynkai/dachshot.'],
    ['Onde funciona?', 'No iPhone e no iPad com iOS 16.4 ou mais recente, em celulares Android e em computadores com um navegador atualizado. Adicione à tela de início e funciona até sem internet. No Android, você também pode compartilhar capturas com ela direto da galeria.'],
  ],
};
