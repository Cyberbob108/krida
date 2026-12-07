# Socket.IO WebSocket Event Contract

All connections validate `CORS_ORIGINS` and authenticate during handshake `auth`:
- **Participant**: `{ role: "participant", participantToken }`
- **Projector**: `{ role: "projector", sessionId, projectorToken }`
- **Host**: `{ role: "host", sessionId }` (uses `HttpOnly` cookie or `auth.token`)

## Client → Server Events

| Event | Allowed Role | Payload | Description |
|---|---|---|---|
| `host:start_event` | `host` | none | Moves `LOBBY` → `LIVE` and opens Question 1. |
| `host:next_question` | `host` | none | Opens next question, or ends event after last question. |
| `host:close_question` | `host` | none | Closes current open question early and reveals answer. |
| `host:pause_event` | `host` | none | Pauses active countdown timer. |
| `host:resume_event` | `host` | none | Resumes countdown timer from saved remaining ms. |
| `host:reveal_leaderboard` | `host` | none | Broadcasts current Top-5 standings to all clients. |
| `host:end_event` | `host` | none | Ends quiz, persists `final_rankings`, broadcasts podium. |
| `answer:submit` | `participant` | `{ questionId, optionId }` | Submits participant's single answer before server deadline. |

## Server → Client Events

| Event | Audience | Payload |
|---|---|---|
| `event:state` | Connecting socket | Full sync payload (`status`, `phase`, `question`, `deadlineAt`, `serverNow`, `myTotalScore`, `alreadyAnswered`, `top5`). |
| `participant:joined` | `host`, `projector` | `{ participantId, displayName }` |
| `participant:count` | `event` room | `{ count }` |
| `question:open` | `event` room | `{ sessionId, question (without isCorrect), openedAt, deadlineAt, serverNow }` |
| `event:paused` | `event` room | `{ sessionId, status: "PAUSED", pausedRemainingMs }` |
| `event:resumed` | `event` room | `{ sessionId, status: "LIVE", deadlineAt, serverNow }` |
| `answer:ack` | `participant` | `{ questionId, accepted, reason? }` |
| `answer:stats` | `host`, `projector` | `{ sessionId, questionId, totalAnswers, optionCounts }` |
| `question:closed` | `event` room | `{ sessionId, questionId, correctOptionId, totalAnswers, distribution, suggestLeaderboard, questionNumber, totalQuestions }` |
| `participant:result` | `participant` | `{ questionId, answered, isCorrect, pointsEarned, totalScore, rank, totalParticipants, correctOptionId }` |
| `leaderboard:top5` | `event` room | `{ sessionId, top5 }` |
| `event:ended` | `event` room | `{ sessionId, top5, podium, totalParticipants }` |
| `quiz:error` | Socket | `{ code, message }` |
