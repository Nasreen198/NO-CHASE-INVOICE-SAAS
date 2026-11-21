# 09b: Corrected Flowchart (review of developer's draft, 2026-11-18)

The developer's flowchart was reviewed; corrections are listed in chat. This is the corrected order, using the same feature numbers.

## A. Trial and sign-up

```mermaid
flowchart TD
    S([START]) --> W[Customer visits website]
    W --> A[Create account, free pilot<br/>all features, usage caps]
    A --> U[Upload invoices, payments, billing contacts]
    U --> V{Data valid?}
    V -- No --> U2[Show errors, fix and re-upload] --> U
    V -- Yes --> M[[Main follow-up flow]]
    M --> T{Pilot ended: wants to purchase?}
    T -- Yes --> P[Choose plan]
    T -- No --> F[Ask optional feedback] --> E([END])
```

## B. Main follow-up flow

```mermaid
flowchart TD
    I[Payments imported / data changed] --> ST
    ST[Status engine: check payment status<br/>F10 partial payment → balance]
    ST --> PD{Fully paid?}
    PD -- Yes --> PAID([Mark paid, END for this invoice])
    PD -- No --> WHY[F2 Why unpaid + next step<br/>claimed paid, promised, disputed, missing PO,<br/>approval pending, wrong contact, opted out, on hold]
    WHY --> RDY{Ready for follow-up?}
    RDY -- No --> HOLD[F5 Hold with reason + review date] --> WAIT[On review date] --> ST
    RDY -- Yes --> PR[F7 Priority list explains itself]
    PR --> CB[F8 One combined reminder per client]
    CB --> DR[F3 Draft: template first, AI if personalised]
    DR --> FC{Facts match invoice?}
    FC -- No --> TF[Use template / fix] --> FC
    FC -- Yes --> RC[F9 Recipient shown: billing contact]
    RC --> AP{User approves?}
    AP -- Edit --> DR
    AP -- Wrong recipient --> FIX[Correct contact] --> RC
    AP -- Don't send now --> HOLD
    AP -- Yes --> RE[F4 Final re-check: payment, balance,<br/>hold, claim, recipient, approval, data age]
    RE --> SAFE{Safe to send?}
    SAFE -- No --> BLK[Block, show reason] --> ST
    SAFE -- Yes --> SEND[Send to test inbox + audit log]
    SEND --> NA[F5 Set next action date] --> WAIT
```

## C. Client reply (an event: can happen any time)

```mermaid
flowchart TD
    R[Client reply received] --> P6[F6 Paste reply: AI suggests status, quotes sentence]
    P6 --> C{User confirms}
    C -- Claims paid --> F1[F1 Already-paid hold, check date set]
    C -- Promise --> PM[Record amount + date, wait until date + grace]
    C -- Dispute / PO / wrong contact / opt-out --> HP[Hold for a person]
    C -- Question --> Q[Note, user replies]
    F1 --> CK{Payment found by check date?}
    CK -- Yes --> ST[Status engine → paid]
    CK -- No --> BK[Back to user: 'Payment not found, ask client?'] --> ST
    PM & HP & Q --> ST2[Status engine]
```
