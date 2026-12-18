# Sintetize — Manual de Bolso

O **Sintetize** é um espaço simples para comunidades (condomínios, bairros, cooperativas e grupos de trabalho) **decidirem juntas**, sem dono, sem moderador único e sem a bagunça de grupos de mensagens.

Cada pessoa tem **1 voz**, as ideias podem ser melhoradas por qualquer membro e as regras mudam apenas quando a comunidade concorda.

---

## 1. Primeiros passos (Onboarding)

1. **Crie seu perfil:** Ao abrir o aplicativo (no celular ou no computador, funcionando até sem internet), escolha seu nome de exibição. Seu acesso fica guardado com segurança no próprio aparelho.
2. **Entre em uma comunidade:** Peça um **convite** (link ou código) para alguém que já participa e toque para entrar.
3. **Ou crie a sua:** Dê um nome, escreva uma descrição simples (o estatuto/combinado do grupo) e defina as regras iniciais.
4. **Faça backup da sua identidade:** No seu **Perfil**, exporte uma cópia criptografada (`.stze-key.json`) protegida por senha para poder restaurar sua chave se trocar ou perder o celular. _(Contatos de confiança e recuperação social assistida estão previstos para uma fase futura.)_

---

## 2. Convites, Entrada e Saída

Para manter a comunidade real e evitar perfis falsos, a entrada e a saída seguem regras simples:

- **Como funciona o convite:**
  - Todo convite tem **prazo de validade** e é de **uso único** (não dá para reaproveitar o mesmo convite para várias pessoas).
  - Apenas **membros ativos** podem convidar (quem está inativo ou já saiu não consegue convidar).
  - A comunidade escolhe nas regras se **qualquer membro ativo** pode convidar ou se apenas **quem fundou a comunidade** envia convites.
- **Proteção extra quando o grupo cresce:**
  - Nos **primeiros 10 membros** _(ajustável nas regras da comunidade)_, basta o convite de quem já está dentro.
  - Acima desse limite inicial (quando qualquer membro pode convidar), entram duas travas de segurança:
    1. **Confirmação em dupla:** outra pessoa ativa (diferente de quem convidou) precisa confirmar a entrada do novo membro.
    2. **Rodízio de convites:** quem acabou de convidar aguarda algumas entradas antes de poder convidar outra pessoa — evitando que alguém encha o grupo de contas falsas.
- **Saída voluntária e volta:**
  - Qualquer pessoa pode **sair da comunidade** a qualquer momento. Ao sair, ela para de votar e de contar no quórum na mesma hora.
  - Se quiser **voltar depois**, basta receber um novo convite válido.
  - _(Se a comunidade usar o registro de Investimentos)_ Sair da comunidade **não apaga** suas participações já oficializadas; elas permanecem registradas até que haja um resgate aprovado.

---

## 3. Como usar no dia a dia

- **Categorias e Assuntos:** Cada tema vira um **Assunto** (ex.: _Portão da Garagem_, _Regras de Convivência_). Você pode escolher se a decisão precisa de **quórum mínimo** para aprovar ou se é uma **consulta aberta** (sem meta mínima).
- **Oficina de Conversa e Rascunhos:** Dentro de cada assunto existe um espaço aberto para conversar, testar ideias em rascunhos e ajustar detalhes antes de publicar uma proposta oficial.
- **Propostas, Melhorias e Anexos:** Qualquer membro pode publicar uma proposta, anexar **imagens, PDFs, textos/planilhas leves ou links de vídeo**, ou **criar uma versão melhorada** a partir da proposta de outra pessoa. Os arquivos enviados ficam organizados na biblioteca da comunidade para serem reaproveitados sem duplicar peso.
- **Visualizar em Lista ou Mapa:** Além da lista tradicional, dá para navegar pelos assuntos e ramificações de propostas em um **mapa visual (grafo)** para enxergar rapidamente o que derivou do quê.
- **Comparar propostas lado a lado:** Você pode comparar qualquer proposta com outra e ver exatamente o que mudou (o que foi adicionado, o que foi cortado e diferenças de valor ou prazo).
- **Seu Apoio (1 por assunto) e Proteção de Prazo:** Você escolhe a proposta que acha melhor e **pode trocar seu apoio** a qualquer momento antes do encerramento. Se houver uma virada perto do fim do prazo, o sistema prorroga o encerramento automaticamente para ninguém ser pego de surpresa.
- **Modelos prontos:** Use modelos da própria comunidade para abrir propostas mais rápido (orçamentos, compras, regras, etc.).
- **Investimentos e Participações _(opcional)_:** Se a comunidade ativar essa função, dá para registrar entradas e resgates de recursos. Cada registro só vira oficial após atingir o apoio da comunidade, e todo mundo acompanha sua porcentagem de participação com transparência.
- **Comunidades em rede / Federações _(visão futura / em estudo)_:** A colaboração entre múltiplas comunidades autônomas em rede será modelada em uma fase dedicada.

---

## 4. Como configurar e editar regras

No Sintetize **não existe administrador com superpoderes**.

- **Editar regras da comunidade:** Qualquer membro pode propor uma atualização nas regras (como porcentagem mínima de apoio para aprovar, prazo para considerar alguém inativo, ativação de investimentos ou limites de criação). A mudança só passa a valer quando atingir o apoio necessário da comunidade.
- **Pontos de conexão (Servidores/Relays):** O convite já traz os endereços recomendados para seu aparelho conversar com o grupo. Se algum sair do ar, qualquer pessoa pode adicionar novos endereços direto nas configurações locais do app — a comunidade nunca fica presa a um único servidor.

---

## 5. Como manter a comunidade limpa e segura

- **Sem travar por quem sumiu:** Se alguém ficar muito tempo sem participar, essa pessoa para de pesar na contagem do quórum automaticamente. No instante em que voltar e apoiar algo, volta a contar normalmente.
- **Navegação sem poluição:** Tópicos ou pedidos sem apoio de ninguém ficam separados da lista principal (com um botão caso você queira vê-los). Assim, mesmo se alguém tentar criar dezenas de assuntos repetidos, o que importa continua fácil de achar.
- **Limpeza periódica (Ciclos):** De tempos em tempos, a comunidade fecha um resumo oficial do período, guardando todas as decisões aprovadas e deixando o ruído antigo fora do caminho para o app continuar leve.
- **Trocou ou perdeu o celular?**
  - **Com backup criptografado:** Na tela inicial (ou no seu Perfil), importe seu arquivo `.stze-key.json` com sua senha para restaurar a mesma chave de assinatura.
  - **Conta invadida / congelamento de emergência _(roadmap)_:** O congelamento de emergência e a recuperação assistida por contatos de confiança estão previstos para uma próxima fase.

---
