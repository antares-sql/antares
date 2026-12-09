# Antares SQL — Integrazione agenti AI (ACP + MCP)

> **Stato:** bozza di specifica · **Pianificazione:** dopo il rilascio di Antares 1.0
> **Scopo del documento:** fissare architettura, regole di sicurezza e interfaccia prima dell'implementazione, in modo che il lavoro possa essere diviso in fasi (anche con l'aiuto di Claude Code).

---

## 1. Obiettivi

- Permettere all'utente di usare **il proprio agente AI** (Copilot, Claude, OpenCode, Gemini CLI, Codex, qualsiasi agente compatibile ACP) dentro Antares, da una chat in una sidebar.
- L'agente può **leggere la struttura** dei database, **eseguire query in sola lettura** (se consentito) e **scrivere query nelle tab**, ma **non esegue mai modifiche**: le esegue l'utente.
- Supportare in modo paritario **agenti e modelli open e locali** (es. OpenCode + Ollama).

## 2. Non obiettivi

- Antares **non** fornisce un modello, un backend, chiavi API o un servizio a pagamento.
- Antares **non** gestisce login o token degli agenti: l'autenticazione avviene nella CLI dell'agente.
- Nessuna telemetria legata all'AI.
- (Per ora) nessun agente "integrato" scritto da zero dentro Antares: si valuterà in futuro.

## 3. Principi

1. **Neutralità:** nessun agente di default, tutti alla pari nel selettore. Antares è open source e no profit: l'utente sceglie, Antares dà solo la possibilità.
2. **Opt-in reale:** funzione inattiva finché non configurata; disattivabile del tutto (sparisce anche il pulsante). Nessun processo o chiamata di rete finché l'utente non invia il primo messaggio.
3. **Il database è l'ultima linea di difesa:** i vincoli di sicurezza devono essere applicati dal motore DB, non da un parser SQL. Il parser serve solo per la UI (riepiloghi, avvisi, evidenziazioni).
4. **L'utente esegue le modifiche:** ogni DML/DDL passa all'utente in una tab, con anteprima.
5. **Politiche per connessione, non per agente:** Antares non può verificare se un agente è davvero locale.

---

## 4. Architettura

```
┌──────────────────────────── Antares (Electron) ─────────────────────────────┐
│                                                                             │
│  Renderer (Vue)                         Main process (Node)                 │
│  ┌──────────────────────┐   IPC   ┌───────────────────────────────────┐     │
│  │ Sidebar chat         │◄───────►│ ACP client (modulo isolato)       │     │
│  │ Tab AI / schede tool │         │  - spawn agente (stdio JSON-RPC)  │     │
│  │ Dialog permessi      │         │  - sessioni per workspace         │     │
│  └──────────────────────┘         ├───────────────────────────────────┤     │
│                                   │ Server MCP di Antares             │     │
│                                   │  - tool: struttura, query, tab    │     │
│                                   │  - politiche per connessione      │     │
│                                   ├───────────────────────────────────┤     │
│                                   │ Connessioni DB dedicate all'agente│     │
│                                   │  (sola lettura, timeout, limiti)  │     │
│                                   └───────────────┬───────────────────┘     │
└───────────────────────────────────────────────────┼─────────────────────────┘
                     stdio (ACP)                     │
              ┌──────────────────────┐               ▼
              │ CLI agente utente    │        Database (via eventuale
              │ copilot / claude-acp │        tunnel SSH della connessione)
              │ opencode / gemini …  │
              └──────────┬───────────┘
                         │ chiama i tool MCP di Antares
                         ▼
                  Modello (cloud o locale, es. Ollama)
```

- **ACP** (Agent Client Protocol): Antares è il *client*, la CLI dell'agente è l'*agente*.
- **MCP** (Model Context Protocol): Antares espone i propri strumenti all'agente, passandoli in `session/new` → `mcpServers`.
- Il protocollo ACP va **isolato in un modulo**, così un cambio di versione (es. ACP v2, in bozza dal 20/07/2026) tocca un solo punto. Si parte dalla **v1 stabile**.

---

## 5. Integrazione ACP

### 5.1 Agenti

- **Elenco agenti:** popolato dal **registro ACP** quando possibile, più alcuni preset noti. Nessun ordinamento che favorisca un fornitore.
  - Copilot: `copilot --acp --stdio` (supporto ACP in anteprima pubblica)
  - Claude: adapter `claude-agent-acp`
  - OpenCode: `opencode acp`
  - Gemini CLI: `gemini --acp`
- **Agente personalizzato:** comando + argomenti + variabili d'ambiente. Garantisce compatibilità con qualsiasi agente ACP.
- **Endpoint del modello** (dove l'agente lo supporta): campo per puntare a un server locale, es. Claude Code su Ollama con `ANTHROPIC_BASE_URL=http://localhost:11434`.

### 5.2 Avvio e ciclo di vita dei processi

- **Windows:** molti agenti sono shim `.cmd` (npm) → serve `shell: true` o la risoluzione dell'eseguibile reale. Un'app Electron avviata da collegamento può non ereditare il PATH del terminale → rilevamento degli agenti installati + campo "percorso eseguibile" come ripiego. Stesso problema per macOS (app GUI).
- Avvio **pigro**: il processo parte al primo messaggio, non all'apertura della sidebar.
- Timeout sull'avvio e sull'`initialize`.
- Chiusura di tutti i processi agente alla chiusura di Antares (niente orfani).
- Crash dell'agente: messaggio in chat + pulsante "riavvia sessione".
- `session/cancel` deve **annullare anche la query DB in corso**.

### 5.3 Inizializzazione e capability

- Leggere da `initialize`:
  - `promptCapabilities` (es. supporto a resource incorporati) → scegliere come inviare il contesto (§8).
  - capability MCP (stdio / HTTP) → scegliere il trasporto del server MCP (§6.1).
  - supporto a ripresa/caricamento sessione → abilitare o no lo storico persistente lato agente.
- **Non dichiarare** capability client per filesystem e terminale.

### 5.4 Autenticazione

- Antares **non** tocca credenziali o token.
- Se l'agente richiede autenticazione, mostrare l'istruzione per la CLI (es. `opencode auth login`, `copilot` login, `claude` login).
- Avviso nella documentazione: se `ANTHROPIC_API_KEY` è presente nell'ambiente, Claude Code usa la chiave API (fatturazione a consumo) invece dell'abbonamento.

### 5.5 Permessi dei tool nativi dell'agente

- Le richieste `session/request_permission` per tool **non** appartenenti al server MCP di Antares (shell, file, web) vengono **negate automaticamente**. Altrimenti l'agente potrebbe aggirare tutto, es. lanciando `mysql -e "…"` dalla shell.
- Comportamento da verificare per ogni adapter (non uniforme).

---

## 6. Server MCP di Antares

### 6.1 Trasporto e sicurezza

- Opzione A — **HTTP su localhost:** porta casuale + token per sessione obbligatorio (qualsiasi processo locale potrebbe altrimenti chiamarlo).
- Opzione B — **stdio tramite ponte:** piccolo eseguibile lanciato dall'agente che comunica con Antares via IPC/named pipe.
- Scelta in base alle capability dichiarate dall'agente. *(Decisione aperta, §16)*

### 6.2 Istruzioni all'agente

ACP non ha un system prompt standard. Le regole vanno nel **campo istruzioni del server MCP** e nelle **descrizioni dei tool**:

- usa sempre il dialetto del motore indicato nel contesto;
- per qualsiasi modifica usa `propose_change`, mai `run_query`;
- includi sempre una query di anteprima per le modifiche;
- se un tool risponde con un rifiuto, non tentare vie alternative: spiega all'utente.

### 6.3 Tool

| Tool | Descrizione | Note |
|---|---|---|
| `list_connections` | Connessioni con AI abilitata, tipo motore e versione | Mai credenziali |
| `list_schemas` | Schemi della connessione del workspace | |
| `search_tables` | Ricerca tabelle per nome/commento, paginata | Per schemi con centinaia di tabelle |
| `describe_table` | DDL, colonne, indici, FK, commenti | Struttura sempre visibile salvo tabelle escluse |
| `run_query` (rimandato, §17) | Esegue SQL sulla connessione dedicata in sola lettura | Timeout, limite righe, controllo piano, permessi tabella (§7) |
| `explain_query` (rimandato, §17) | Piano di esecuzione **senza** `ANALYZE` | Forma imposta da Antares |
| `open_query_tab` | Crea una tab AI con SQL | Solo tab AI |
| `write_to_tab` | Scrive in una tab AI dell'agente | Fallisce con messaggio chiaro se la tab è stata presa dall'utente |
| `suggest_edit` | Propone una modifica in una tab utente come diff | L'utente accetta/rifiuta |
| `propose_change` | `(sql, motivazione, preview_sql)` → tab "In attesa dell'utente" | Vedi §9 |
| `get_tab_result` | Esito dell'esecuzione fatta dall'utente su una tab AI | Righe modificate / errore / versione finale SQL |

- Tutti i rifiuti restituiscono **messaggi leggibili e azionabili** (es. "timeout dopo 5s: aggiungi un filtro o un LIMIT", "è una modifica: usa propose_change", "accesso negato a `customers`").

---

## 7. Politiche per connessione (tab "AI" nella maschera di connessione)

> **Decisione 2026-12-09:** gli agenti non eseguono query (niente `run_query`/`explain_query`, decisione rimandata). Le politiche si riducono a: agente sì/no sulla connessione e **tabelle escluse** (invisibili all'agente, struttura inclusa). Lettura dati, timeout, righe massime, soglia di costo e permessi per tabella via piano (§7.3, §10.1, §10.2, §11) restano come progetto per quando la decisione verrà ripresa.

### 7.1 Campi

- **Preset:** Disattivato · Sviluppo · Sensibile · Personalizzato
- **Lettura dati:** consentita · per tabella con permesso · solo struttura
- **Tabelle escluse:** invisibili all'agente, anche nella struttura (es. utenti, token, hash password)
- **Timeout** query (server-side)
- **Righe massime** restituite
- **Soglia di costo del piano** oltre la quale chiedere conferma
- **Credenziali dedicate per l'agente** (opzionali, utente DB con permessi ridotti)
- **Permessi ricordati** + pulsante "azzera"

### 7.2 Preset

| | Disattivato | Sviluppo | Sensibile |
|---|---|---|---|
| Agente sulla connessione | no | sì | sì |
| `run_query` | — | sì | solo con permesso per tabella |
| Lettura dati | — | consentita | per tabella con permesso |
| Timeout | — | ampio (es. 60s) | breve (es. 5s) |
| Conferma prima del Run di tab AI | — | se statement distruttivi | sempre |

- Default per connessioni esistenti dopo l'aggiornamento: **Disattivato**.

### 7.3 Permessi per tabella

1. L'agente chiama `run_query`.
2. Antares esegue `EXPLAIN` (formato JSON) e ricava le tabelle **realmente** toccate (viste e CTE risolte dal motore).
3. Tabella non approvata → la chiamata MCP resta in attesa, dialog: **Consenti una volta / Sempre per questa connessione / Tutto lo schema / Nega**.
4. Negato → risposta all'agente "accesso negato a `<tabella>`".

- Funzioni/procedure utente nel piano → blocco o conferma esplicita (il piano non dice cosa leggono).
- Piano non ottenibile → blocco.
- La **struttura** resta sempre visibile (tranne tabelle escluse): il permesso riguarda solo i dati.

---

## 8. Contesto e scope

- **Una sessione ACP per workspace.** Le query dell'agente vivono nelle tab AI legate a connessione e schema del workspace: cambiare connessione altrove non le influenza.
- **Contesto allegato a ogni prompt** come content block:
  - `resource` (incorporato): testo della tab attiva, DDL rilevante;
  - `resource_link`: tabelle citate, risolte on demand tramite tool;
  - URI interni, es. `antares://conn/<id>/schema/<nome>/table/<nome>`.
  - Se l'agente non supporta i resource incorporati → ripiego su testo formattato.
- **Contenuto predefinito:**

| Elemento | Default |
|---|---|
| Tipo motore e versione (senza credenziali) | sempre |
| Schema selezionato | sempre |
| Testo della tab query attiva | sempre |
| DDL tabelle citate | link, on demand |
| Righe di una tab dati | solo su azione esplicita, con limite |

- **UI:** chip rimovibili sopra l'input (connessione · schema · tab) + `@tabella` per aggiungere.
- Cambio di contesto a metà conversazione → indicatore in chat ("contesto cambiato: ora schema `analytics`").
- Lo **scope vincolante** è applicato dal server MCP, non dal prompt.

---

## 9. Tab AI

### 9.1 Stati

| Stato | Chi scrive | Chi esegue | Note |
|---|---|---|---|
| **Agente** | agente (editor bloccato per l'utente durante la scrittura) | agente solo via `run_query` (sola lettura) | Pulsante "Prendi il controllo" |
| **In attesa dell'utente** | nessuno (l'utente può modificare) | utente | Creato da `propose_change`, l'agente non può più modificarla |
| **Utente** | utente | utente | Diventa una tab normale sulla connessione dell'utente; l'agente perde l'accesso |

- Indicazione visiva chiara delle tab AI (icona/colore).
- L'agente **riusa** le proprie tab; tetto massimo per sessione, raggruppate sotto la sessione chat.
- Dopo l'esecuzione utente, esito restituito all'agente (`get_tab_result`); le righe solo se la politica lo consente.

### 9.2 Flusso `propose_change`

1. L'agente fornisce `sql`, `motivazione`, `preview_sql` (es. `SELECT COUNT(*)` + prime righe con lo stesso `WHERE`).
2. Antares esegue `preview_sql` in sola lettura.
3. Scheda in chat: cosa fa, tabelle coinvolte, n. statement, righe previste + esempio.
4. Tab in stato "In attesa dell'utente".
5. Prima del Run: riepilogo statement pericolosi (vedi §10.3).
6. Opzionale, dove il motore lo consente: esecuzione in transazione → "N righe modificate → Commit / Rollback" (non per DDL MySQL).
7. Mostrare esito reale accanto a quello previsto (i dati possono cambiare tra anteprima ed esecuzione).

---

## 10. Sicurezza (difesa a strati)

### 10.1 Connessione dedicata all'agente

- Separata da quella dell'utente (stesse impostazioni, stesso tunnel SSH).
- Sola lettura applicata dal motore (§11).
- Query multiple disabilitate (es. `multipleStatements: false` in mysql2).
- Una query alla volta per sessione.

### 10.2 Limiti di carico

- Timeout **server-side** (un timeout solo client lascia la query in esecuzione) + annullamento esplicito allo scadere come rete di sicurezza.
- `lock_timeout` dove disponibile.
- Lettura con cursore/stream fermandosi a N righe (non affidarsi al `LIMIT` scritto dall'agente); troncamento di BLOB e testi lunghi.
- `EXPLAIN` preventivo: sopra soglia di costo/righe stimate → conferma o piano restituito all'agente.

### 10.3 Statement distruttivi (lato UI)

- Parser SQL vero (non regex), statement per statement.
- `DROP DATABASE/SCHEMA/TABLE`, `TRUNCATE`, `UPDATE`/`DELETE` senza `WHERE`: conferma digitando il nome dell'oggetto.
- Evidenziazione nell'editor degli statement distruttivi nelle tab con contenuto dell'agente.
- Riepilogo prima del Run ("1 `DROP`, 2 `UPDATE` senza `WHERE`") per contrastare il "Run per abitudine".
- Spunto (da DataGrip): prima di `DROP`/rename, verifica delle dipendenze (viste, procedure, FK).

### 10.4 Rischi noti

- **Prompt injection** da commenti di tabelle/colonne e dai risultati delle `SELECT`. Mitigazione: le scritture restano all'utente.
- **Stanchezza da conferme/permessi**: scelte "sempre"/"tutto lo schema" ricordate per connessione.
- **Tool nativi dell'agente**: negati (§5.5).

### 10.5 Tracciabilità

- Storico query con etichetta "AI" + prompt che l'ha generata.

---

## 11. Tabella motori

> Valori da verificare in fase di implementazione: segnati con ⚠️.

| Motore | Sola lettura | Timeout | Annullamento | Tabelle dal piano |
|---|---|---|---|---|
| **PostgreSQL** | `SET default_transaction_read_only = on` (blocca anche DDL) | `statement_timeout`, `lock_timeout` | `pg_cancel_backend()` | `EXPLAIN (VERBOSE, FORMAT JSON)` |
| **MySQL** | utente con solo `SELECT` (consigliato). `START TRANSACTION READ ONLY` **non basta** (DDL = commit implicito). ⚠️ testare `SET SESSION transaction_read_only = 1` con DDL | `max_execution_time` (solo `SELECT`) | `KILL QUERY` | `EXPLAIN FORMAT=JSON` |
| **MariaDB** | come MySQL ⚠️ | `max_statement_time` | `KILL QUERY` | `EXPLAIN FORMAT=JSON` ⚠️ formato diverso da MySQL |
| **SQLite** | apertura read-only o `PRAGMA query_only = ON` | interrupt da timer (in-process) | `sqlite3_interrupt` | `sqlite3_set_authorizer` ⚠️ verificare supporto nel driver; ripiego `EXPLAIN QUERY PLAN` |
| **SQL Server** | login con solo ruolo `db_datareader` (consigliato). Non esiste una transazione read-only: `ApplicationIntent=ReadOnly` instrada solo verso le repliche secondarie, **non blocca** le scritture sul primario. ⚠️ Ripiego: esecuzione sempre dentro `BEGIN TRAN … ROLLBACK` + blocco degli statement non transazionali (`CREATE/ALTER DATABASE`, `BACKUP`, procedure estese come `xp_cmdshell`) | nessun timeout di sessione lato server: `requestTimeout` del driver (tedious), che invia un segnale di annullamento al server ⚠️ verificare; `SET LOCK_TIMEOUT` | `connection.cancel()` (attention) o `KILL <session_id>` | `SET SHOWPLAN_XML ON` (piano stimato senza esecuzione, viste espanse) → oggetti dall'XML |
| **Firebird** | transazione read-only ⚠️ verificare driver | statement timeout (Firebird 4+) ⚠️ | ⚠️ da verificare | ⚠️ piano limitato → ripiego parser + conferma |
| **DuckDB** (non ancora supportato da Antares, previsto) | `access_mode = READ_ONLY` ⚠️ compatibilità con istanza già aperta in scrittura | interrupt da timer | interrupt connessione | `EXPLAIN (FORMAT JSON)` ⚠️ |

- Dove un meccanismo manca: ripiego più restrittivo (es. solo struttura, o conferma esplicita).
- **SQL Server:** un batch T-SQL accetta più statement di per sé (`GO` è solo un separatore lato client), quindi non esiste un'opzione equivalente a `multipleStatements: false`. Su questo motore la garanzia vera è il login con sola lettura; senza, il preset predefinito dovrebbe essere "solo struttura".

---

## 12. Interfaccia

### 12.1 Accesso

- Pulsante nella barra superiore (destra) che apre la **sidebar destra** con la chat. Scorciatoia da tastiera (es. `Ctrl+Shift+A`).
- Sidebar ridimensionabile; larghezza e apertura ricordate.
- Disattivazione globale dalle impostazioni → pulsante nascosto, interfaccia identica a prima.

### 12.2 Stati vuoti

- **Nessun agente configurato:** testo breve + elenco agenti possibili (inclusi locali) + pulsante verso le impostazioni. Indicazione che è facoltativo e disattivabile.
- **Connessione con AI disattivata:** messaggio + link alla tab AI della connessione.
- **Agente non installato / non autenticato / processo terminato:** messaggi specifici con istruzioni.
- Riga informativa: "L'uso dell'agente può consumare la quota del tuo abbonamento, secondo le condizioni del fornitore."

### 12.3 Chat (la UI è di Antares, ACP non ne fornisce)

Rendering delle notifiche `session/update`:

- `agent_message_chunk` → markdown in streaming, evidenziazione SQL
- `agent_thought_chunk` → blocco comprimibile
- `tool_call` / `tool_call_update` → stato (in attesa, in corso, completato, fallito)
- `plan` → lista passi con stato
- comandi/modalità dichiarati dall'agente → suggerimenti nell'input (supporto variabile)

**Schede dedicate per i tool di Antares:**

- `describe_table` → "Struttura letta: `shop.orders`" + link
- `run_query` → query, tempo, righe, "apri risultati"
- `propose_change` → scheda "In attesa dell'utente" con anteprima e link alla tab
- permesso tabella → dialog Consenti una volta / Sempre / Tutto lo schema / Nega

Altri elementi: selettore agente, pulsante stop (`session/cancel`), chip di contesto.

---

## 13. Costi, account e documentazione utente

- Antares non ha costi per l'AI: ogni utente usa il proprio agente/abbonamento.
- Note da riportare nella documentazione (e ricontrollare prima del rilascio, le condizioni cambiano spesso):
  - **Copilot:** consuma la quota del piano (richieste premium / modello di fatturazione attuale di GitHub).
  - **Claude:** a fine novembre 2026 l'uso tramite Agent SDK/ACP attinge ai limiti dell'abbonamento (un cambio annunciato verso un credito separato è stato sospeso). Consumo visibile su claude.ai → Impostazioni → Utilizzo o con `/usage` in Claude Code. Attenzione a `ANTHROPIC_API_KEY`.
  - **OpenCode + Ollama:** nessun costo di servizio.
- Pagina dedicata: **"Usare Antares con un modello locale"** (OpenCode + Ollama), con lo stesso livello di dettaglio delle altre.

---

## 14. Privacy e dati

- **Storico chat:** contiene query e potenzialmente dati. Decidere dove salvarlo, per quanto, e prevedere l'opzione "non salvare".
- Consenso esplicito per connessione prima di inviare dati (non solo struttura) all'agente.
- Nessuna credenziale passa mai all'agente.
- Endpoint dichiarato dall'agente mostrato all'utente, a titolo informativo.

---

## 15. Trasversali

- **i18n:** tutte le stringhe nuove nel sistema di traduzioni da subito.
- **Accessibilità:** focus tastiera tra chat e tab, annunci per lettori di schermo durante lo streaming.
- **Più workspace/finestre:** una sessione per workspace; definire il comportamento con due workspace sulla stessa connessione.

### 15.1 Test

1. **Agente finto scriptato** (in-process con l'SDK ACP, in CI): copioni deterministici che provano `DROP` via `run_query`, lettura di tabelle non autorizzate, `propose_change`, cancellazione a metà, risposte malformate, timeout. Le regole di sicurezza si testano qui.
2. **OpenCode + Ollama in locale:** flussi realistici, streaming, UI, robustezza con modelli piccoli.
3. **Agenti reali (Claude, Copilot):** solo verifiche finali per adapter (permessi, tool nativi negati, capability). Sessioni brevi su DB di test piccolo, account personale.

---

## 16. Rilascio

| Fase | Canale | Contenuto |
|---|---|---|
| 0 | — | Prototipo con agente finto + server MCP solo struttura |
| 1 — MVP | nightly, dietro flag | Sidebar, 1 agente (Copilot), tool struttura + tab AI + `propose_change`, modalità "solo struttura", diniego tool nativi |
| 2 | nightly/beta | Tabelle escluse gestibili dall'utente (maschera connessione), restrizioni dei preset applicate sempre dal main, avviso per agenti personalizzati. **Senza** `run_query` (decisione 2026-12-09) |
| 3 | beta | Anteprime, transazione Commit/Rollback, storico query con etichetta AI. Permessi per tabella via piano solo se `run_query` verrà introdotto |
| 4 | stabile | Documentazione completa (incl. locale), i18n completo, criteri di uscita soddisfatti |

Criteri per passare di fase: test dell'agente finto verdi su tutti i motori supportati; nessuna scrittura possibile dall'agente in nessun motore; prove manuali con almeno un agente cloud e uno locale.

---

## 17. Decisioni aperte

- [ ] Trasporto MCP: HTTP con token vs stdio con ponte IPC
- [ ] Libreria parser SQL per i riepiloghi UI (copertura dialetti)
- [ ] MySQL: verifica `transaction_read_only` di sessione con DDL
- [ ] SQLite: authorizer disponibile nel driver usato?
- [ ] SQL Server: sola lettura senza login dedicato (transazione con rollback forzato è sufficiente?) e affidabilità dell'annullamento via `requestTimeout`
- [ ] Firebird e DuckDB: meccanismi di sola lettura/timeout/annullamento
- [ ] Popolamento elenco agenti dal registro ACP vs lista curata
- [ ] Valori predefiniti di timeout, righe massime, soglia costo piano (solo con `run_query`)
- [x] Opzione "ridai il controllo all'agente" su una tab presa dall'utente → l'agente la richiede con `request_tab_access` e l'utente decide (2026-12-09)
- [ ] `run_query`/`explain_query`: rimandati (2026-12-09), gli agenti non eseguono query
- [x] Dove e come salvare lo storico chat → `ai-chats.json`, opzione "non salvare" (fase 1d)
- [x] Futuro: agente minimo integrato che parla direttamente con Ollama → fatto (fase 1d)

---

## 18. Riferimenti

- Agent Client Protocol — https://agentclientprotocol.com
- Copilot CLI ACP server — https://docs.github.com/en/copilot/reference/acp-server
- Claude Agent ACP — https://github.com/agentclientprotocol/claude-agent-acp
- OpenCode ACP — https://opencode.ai/docs/cli/acp/
- Ollama, compatibilità API Anthropic — https://docs.ollama.com/api/anthropic-compatibility
- DuckDB ACP (architettura di riferimento: client ACP + MCP, tool nativi bloccati, safe mode) — https://github.com/sidequery/duckdb-acp
- DataGrip, agenti AI — https://www.jetbrains.com/help/datagrip/2026.3/use-ai-agents-with-datagrip.html
- Claude Agent SDK con piano Claude — https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
