"use client";
import {TASK_RATING_LABEL,type TaskRating,type TaskReview} from "@/lib/task-contract";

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
  <p className="task-review-hint">Dein Satz geht als Beobachtung ins Learning Brain. Die Bewertung bleibt an der Aufgabe.</p>
 </div>;
}

/** Anzeige der Bewertung im Laufbeleg. */
export function TaskRatingChip({rating}:{rating:TaskRating}){
 return rating?<span className="task-rating-chip" data-rating={rating}>{TASK_RATING_LABEL[rating]}</span>:null;
}
