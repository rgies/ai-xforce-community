"use client";
import {useState} from "react";
import {TASK_RATING_LABEL,type TaskRating,type TaskReview,type TaskRunReceipt} from "@/lib/task-contract";

const RATINGS=Object.entries(TASK_RATING_LABEL) as [Exclude<TaskRating,"">,string][];

/** Bewertung bei der Abnahme: Stufe und ein Satz sind freiwillig; erneuter Klick hebt die Stufe auf. */
export function TaskReviewInput({value,onChange,disabled}:{value:TaskReview;onChange:(v:TaskReview)=>void;disabled:boolean}){
 return <div className="task-review">
  <fieldset className="task-review-ratings" disabled={disabled}>
   <legend>Wie gut ist das Ergebnis?</legend>
   <div className="task-review-options">{RATINGS.map(([key,label])=><button key={key} type="button" className="task-review-option" data-rating={key} aria-pressed={value.rating===key} onClick={()=>onChange({...value,rating:value.rating===key?"":key})}>{label}</button>)}</div>
   <small className="task-muted">Freiwillig. Du kannst auch ohne Bewertung abnehmen.</small>
  </fieldset>
  <label className="task-review-note"><span>Was war gut oder schlecht? <span className="task-muted">(optional, ein Satz)</span></span>
   <textarea rows={2} maxLength={300} disabled={disabled} value={value.note} placeholder="z. B. Kunde fand die grafische Aufbereitung überzeugend." onChange={e=>onChange({...value,note:e.target.value})}/>
  </label>
  <p className="task-review-hint">Dein Satz geht als Beobachtung ins Learning Brain. Die Bewertung bleibt an der Aufgabe; Kritik mit Satz nutzt der Agenten-Coach.</p>
 </div>;
}

/** Nachträgliche Bewertung eines abgeschlossenen Laufs: Ein Klick auf die Stufe speichert sofort, der Satz ist freiwillig. */
export function RunRating({run,disabled,onRate}:{run:TaskRunReceipt;disabled:boolean;onRate:(runId:string,review:TaskReview)=>void}){
 const [note,setNote]=useState(run.ratingNote),text=note.trim();
 return <div className="task-review task-run-rating">
  <fieldset className="task-review-ratings" disabled={disabled}>
   <legend>Wie gut war dieses Ergebnis?</legend>
   <div className="task-review-options">{RATINGS.map(([key,label])=><button key={key} type="button" className="task-review-option" data-rating={key} aria-pressed={run.rating===key} onClick={()=>{if(run.rating!==key||text!==run.ratingNote)onRate(run.runId,{rating:key,note:text});}}>{label}</button>)}</div>
  </fieldset>
  {(run.rating||run.ratingNote)&&<div className="task-run-note"><input aria-label="Was war gut oder schlecht?" maxLength={300} disabled={disabled} value={note} placeholder={run.rating==="good"?"Was war gut? (optional, ein Satz)":"Was hat gefehlt? Aus deinem Satz lernt der KI-Mitarbeiter."} onChange={e=>setNote(e.target.value)}/>{text!==run.ratingNote&&(text||run.rating)&&<button type="button" className="secondary" disabled={disabled} onClick={()=>onRate(run.runId,{rating:run.rating,note:text})}>Satz speichern</button>}</div>}
 </div>;
}

/** Anzeige der Bewertung im Laufbeleg. */
export function TaskRatingChip({rating}:{rating:TaskRating}){
 return rating?<span className="task-rating-chip" data-rating={rating}>{TASK_RATING_LABEL[rating]}</span>:null;
}
