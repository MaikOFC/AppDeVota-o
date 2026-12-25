# Security Spec — Clube dos Gaymers (Firestore Votes)

## 1. Data Invariants

1. **Uma pessoa, um voto por rodada**: Cada voto vive em `/rounds/{roundId}/votes/{userId}` onde `userId == request.auth.uid`. Não há permissão de `update` nem `delete` para clientes.
2. **Contagem atômica e limite de 11 participantes**: A criação de um voto exige atualizar/criar `/rounds/{roundId}` na mesma transação/batch (`getAfter`), incrementando `voteCount` em exatamente `+1`, com limite máximo `11`.
3. **Votação secreta até todos votarem**:
   - `get` em `/rounds/{roundId}/votes/{userId}` é permitido apenas ao próprio dono (`request.auth.uid == userId`) **ou** quando `voteCount >= 11`.
   - `list` em `/rounds/{roundId}/votes` é permitido apenas quando `voteCount >= 11`.
4. **Integridade de esquema e limites**:
   - `roundId` e `userId` validados por regex `^[a-zA-Z0-9_\-]+$` e tamanho máximo.
   - `pessoa` com tamanho entre `2` e `40`.
   - `jogosIds` com `1` ou `2` elementos distintos (strings com tamanho `1..64`).
   - `createdAt` e `updatedAt` exigem `request.time`.
   - Chaves estritas (`hasAll` + `hasOnly`) impedindo campos fantasmas.
5. **Isolamento de PII**: Emails não são gravados no Firestore; apenas o nome escolhido para exibição (`pessoa`) e os IDs dos jogos (`jogosIds`).
6. **Autenticação verificada**: Escritas e leituras de votos individuais exigem conta autenticada com `request.auth.token.email_verified == true` ou login via provedor Google (`request.auth.token.firebase.sign_in_provider == 'google.com'`). Apenas o `get` individual do contador agregado `/rounds/{roundId}` (sem dados pessoais) é liberado para exibir o progresso na tela inicial; `list` em `/rounds` permanece bloqueado.
7. **Lista pública de nomes separada do voto secreto**: A subcoleção `/rounds/{roundId}/voters/{userId}` armazena apenas `roundId`, `ownerUid`, `pessoa` e `createdAt` (nunca `jogosIds`), permitindo exibir quem já votou na tela inicial sem expor os jogos antes de 11 votos. A criação exige um voto correspondente do mesmo `uid` com exatamente o mesmo nome (`pessoa`), na mesma transação ou como sincronização única de um voto anterior (inclusive pelo dono do clube autenticado via Google para sincronizar votos anteriores sem exibir os jogos na interface).

## 2. Dirty Dozen Payloads (todos devem retornar PERMISSION_DENIED)

1. Usuário não autenticado tentando listar `/rounds` ou ler `/rounds/rodada-01/votes/userA`.
2. Usuário não autenticado tentando criar `/rounds/rodada-01/votes/userA`.
3. Usuário autenticado com `email_verified: false` tentando votar.
4. Usuário `userA` tentando votar no caminho `/rounds/rodada-01/votes/userB` (spoofing de UID).
5. Usuário `userA` enviando `ownerUid: "userB"` no payload (spoofing de identidade).
6. Usuário enviando campo extra `"isAdmin": true` no voto (shadow field).
7. Usuário enviando `jogosIds` com 3 jogos `["hades", "control", "bioshock"]`.
8. Usuário enviando `jogosIds` duplicado `["hades", "hades"]`.
9. Usuário enviando `pessoa: "A"` (menor que 2 caracteres) ou string com 100+ caracteres.
10. Usuário enviando timestamp falso no campo `createdAt` diferente de `request.time`.
11. Usuário tentando votar sem atualizar `/rounds/rodada-01.voteCount` atomicamente no mesmo batch.
12. Usuário `userA` tentando listar `/rounds/rodada-01/votes` ou ler o voto de `userB` enquanto `voteCount < 11`.
