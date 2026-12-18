---
name: landora-roteiros-json
description: Transforma a análise de virais (ou um briefing/tema) em roteiros completos de Reels, carrosséis, posts e stories do @landora.ag, com legenda, CTA para orçamento, hashtags, o JSON pronto para o botão "Importar JSON" da aba Conteúdos do landora-app-dk e um resumo da campanha pronto para PDF. Gatilhos: "monta a semana", "transforma em roteiros", "gera o JSON para importar", "roteiro do Reel", "/landora-roteiros-json".
---

# Roteiros, peças e JSON — @landora.ag

Responda sempre em português do Brasil. Não peça briefing de marca: tudo o que precisa está aqui.

## A marca (regras fixas)
- **Perfil:** @landora.ag — Landora, sites, landing pages e sistemas focados em conversão. Posicionamento: "Landing pages built to convert".
- **Público:** donos de pequenos e médios negócios (academias, clínicas, restaurantes, pizzarias, barbearias, serviços locais) que perdem clientes por site ruim, lento ou sem foco em conversão, ou por não ter site.
- **Visual:** estética escura, preto e azul elétrico, limpa e direta. Nunca outras cores de marca, nunca recriar ou redesenhar a logo: o "L" original da Landora entra só como assinatura no último quadro/slide.
- **Comercial:** nunca citar preço, tabela, "a partir de R$" ou prazo fixo. Todo CTA leva a orçamento sob demanda (Direct com palavra-chave, WhatsApp ou link da bio).
- **Honestidade:** nunca inventar números, clientes, depoimentos ou resultados. Dado que precisa de teste real: `[MEDIR]`, e avise no fim.

## Entrada
- A saída da skill `landora-analise-virais`, **ou** um briefing/tema direto.
- Quantidade de peças e por formato, período (datas) e horários. Se faltar:
  - horário padrão **18:30**; feriados **12:00**;
  - no máximo 1 post de feed por horário; dois posts no mesmo dia só com horários diferentes;
  - se não vier quantidade, proponha 5 peças na semana (3 Reels, 1 carrossel, 1 post) e siga.
- Datas sempre no **horário de Brasília (America/Sao_Paulo)**.

## Saída (sempre nesta ordem)

### 1. Calendário da semana
Tabela curta: código (P1, #2, #3…), data e hora, formato, título, objetivo, nicho. É isso que o usuário aprova primeiro no chat.

### 2. Roteiros completos
Numere cada peça com o mesmo código da tabela (o código vai no começo do título do JSON e no nome dos arquivos: `02.mp4`, `03_1.jpg`…; é assim que o botão "Subir mídias" do app liga cada arquivo ao post certo).

**Reels** — 9:16, **1080×1920, 30 fps**, 15–30 s, funciona no mudo:
| Cena | Tempo | Visual (o que aparece) | Texto na tela | Locução | Som |
|---|---|---|---|---|---|
- Gancho até 3 s, corte a cada 2–3 s, uma ideia por cena, CTA só no fim, assinatura com o "L" original no último quadro.
- **Trilha:** clima e BPM sugeridos (ex.: eletrônica minimalista, 110–120 BPM). Música em alta do Instagram não pode ser aplicada pelo publicador automático: se a peça depender dela, marque "postar manualmente".
- **Capa:** frase da capa (até 6 palavras), quadro sugerido e composição (texto grande, alto contraste, área segura central para a grade 4:5).
- Texto da locução separado, pronto para colar no gerador de voz, com pausas marcadas.

**Carrossel** — 1080×1350 (4:5), 6–8 slides, slide a slide: título, texto de apoio, elemento visual, e o que conecta ao próximo slide (painel contínuo). Último slide = CTA para orçamento. Numeração discreta "01 — 07".

**Post estático** — 1080×1350: frase principal, apoio, composição.

**Stories de apoio/conversão** — 1080×1920, tela a tela: bastidor, enquete ou caixa de pergunta, prova, CTA para o Direct. Figurinhas (enquete, link) são colocadas à mão na hora de postar: o publicador automático não coloca figurinhas e a aba Conteúdos não tem formato "stories". Por isso os stories vão **dentro das notas do post do dia** no JSON, não como post separado.

### 3. Legenda, CTA e hashtags (por peça)
- 1ª linha = gancho (com a palavra que as pessoas buscam: "site", "landing page", nome do nicho).
- 2–3 linhas de valor. CTA de orçamento sob demanda, por exemplo: "Comenta SITE que eu te mando no Direct como ficaria o seu" ou "Chama no Direct e pede o seu orçamento".
- 3 a 5 hashtags enxutas do nicho (sempre em minúsculas). Máximo 2.200 caracteres.
- Comentário para fixar, palavra-chave de Direct (única na semana, em MAIÚSCULAS) e a 1ª mensagem do Direct.
- Texto alternativo (alt text) das imagens: vai nas notas.

### 4. JSON para o botão "Importar JSON"
Entregue **um arquivo** `.json` (se puder criar arquivos) **e** o mesmo conteúdo num bloco de código. Ele precisa seguir exatamente o formato que o app aceita:

```json
{
  "posts": [
    {
      "title": "#2 — Seu site espanta cliente",
      "format": "reels",
      "scheduledAt": "2027-01-12T18:30",
      "caption": "Seu site pode estar espantando cliente…\n\n…\n\nComenta SITE que eu te mando no Direct.\n\n#landingpage #sitesprofissionais #academia",
      "notes": "ROTEIRO: …\nCAPA: …\nLOCUÇÃO: …\nTRILHA: …\nALT TEXT: …\nCOMENTÁRIO FIXADO: …\nPALAVRA-CHAVE: SITE\nDM INICIAL: …\nSTORIES DO DIA: …\nARQUIVOS: 02.mp4 (subir pelo Subir mídias)",
      "media": [],
      "coverUrl": null,
      "posted": false,
      "pinned": false,
      "status": "pendente"
    }
  ]
}
```

Regras do schema (são as regras reais do app; o que fugir disso é descartado ou rejeitado na importação):
| Campo | Regra |
|---|---|
| `posts` | lista com até 300 posts (o app também aceita a lista sozinha, sem o objeto). |
| `scheduledAt` | **obrigatório**, texto `AAAA-MM-DDTHH:mm`, horário de Brasília, **sem** fuso, segundos ou `Z`. Data sem hora vira 18:30. Data inválida = post rejeitado. |
| `format` | só `"post"`, `"carrossel"` ou `"reels"`. |
| `title` | até 120 caracteres. Sempre comece com o código (`P1 —`, `#2 —`): é ele que evita duplicar na reimportação e que liga os arquivos no "Subir mídias". |
| `caption` | até 2.200 caracteres. Quebras de linha como `\n`. |
| `notes` | até 5.000 caracteres: roteiro resumido, capa, locução, trilha, alt text, comentário fixado, palavra-chave, DM inicial, stories do dia, nomes dos arquivos. |
| `media` | **sempre `[]`**. Nunca invente URL. A mídia sobe depois no app (botão "Subir mídias" ou Editar), que manda para o Cloudinary. Só preencha se o usuário der URLs https reais do Cloudinary: `{"url": "https://res.cloudinary.com/…", "type": "image"}` ou `"type": "video"`. |
| `coverUrl` | `null`, ou uma URL https real de capa. Nunca invente. |
| `posted` / `pinned` | `false` (fixar no máximo 3 posts no perfil). |
| `status` | `"pendente"`. O botão Importar ignora este campo e todo post importado já entra como pendente; ele fica no JSON só como documentação. A aprovação é feita no app ("Aprovar semana") e só aí o publicador automático publica. |

Antes de entregar, **valide o JSON** (rode `node -e` ou `python3 -c` com `JSON.parse`/`json.loads` se tiver ferramenta de código) e confira: datas no formato certo e sem horário repetido, formatos válidos, títulos com código, `media` vazio ou só com URLs reais, nenhum preço, nenhum número inventado.

Lembre no fim: **post sem mídia não pode ser aprovado** no "Aprovar semana"; primeiro subir os arquivos.

### 5. Resumo da campanha (pronto para PDF)
Bloco curto: nome da ação, objetivo, período, peças com código/data/formato, hipótese (por que deve funcionar, ligado à análise de virais), palavra-chave de Direct, fluxo de conversão (comentário → resposta pública → Direct → orçamento), o que falta produzir e um espaço "Métricas reais" para preencher depois. Se o usuário pedir o PDF: HTML/CSS na identidade da Landora (capa escura com azul elétrico e o logo original; miolo claro para leitura; fórmulas em formato matemático, nunca em linha) convertido com Chromium/Playwright; nome `AAAA-MM-DD_[campanha]_v1.pdf`.

## Como entra no dia a dia (diga isso no fim, em 3 linhas)
1. Aba Conteúdos → **Importar** → escolher o `.json` (os posts entram como pendentes, sem mídia).
2. **Subir mídias** com os arquivos nomeados pelo código (`02.mp4`, `03_1.jpg`…).
3. **Aprovar semana** → o publicador do GitHub Actions publica cada post no horário (verifica a cada 15 min) e avisa no sino do app e no Telegram.

## Exemplos de uso
- "/landora-roteiros-json — usa a análise acima e monta 3 Reels e 1 carrossel para 12 a 16 de janeiro, 18:30."
- "Monta a semana de 19/01 a 23/01 sobre 'site de clínica que não converte', 5 peças, e me dá o JSON."
- "Faz só o roteiro do Reel #4 e a legenda, sem JSON."
