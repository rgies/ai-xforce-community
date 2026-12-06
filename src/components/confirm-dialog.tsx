"use client";
import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import "./confirm-dialog.css";
export function ConfirmDialog({title,children,confirmLabel,danger=false,icon,onCancel,onConfirm}:{title:string;children:ReactNode;confirmLabel:string;danger?:boolean;icon?:ReactNode;onCancel:()=>void;onConfirm:()=>void}){
  const ref=useRef<HTMLDialogElement>(null), cancel=useRef<HTMLButtonElement>(null), id=useId();
  useEffect(()=>{const dialog=ref.current;if(!dialog)return;const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;dialog.showModal();cancel.current?.focus();return()=>{dialog.close();if(previous?.isConnected)previous.focus();};},[]);
  return <dialog ref={ref} className="xf-confirm" aria-labelledby={id} onCancel={event=>{event.preventDefault();onCancel();}}>
    <div className="xf-confirm-top"><span className={"xf-confirm-icon"+(danger?" danger":"")} aria-hidden="true">{icon??(danger?"!":"✓")}</span><button type="button" className="xf-confirm-close" onClick={onCancel} aria-label="Dialog schließen">×</button></div>
    <h2 id={id}>{title}</h2><div className="xf-confirm-content">{children}</div>
    <div className="xf-confirm-actions"><button ref={cancel} type="button" className="secondary" onClick={onCancel}>Abbrechen</button><button type="button" className={danger?"xf-danger":"xf-primary"} onClick={onConfirm}>{confirmLabel}</button></div>
  </dialog>;
}

type ConfirmationAction={title:string;description:ReactNode;confirmLabel:string;danger?:boolean;onConfirm:()=>void};
export function useConfirmAction(){
  const [request,setRequest]=useState<ConfirmationAction|null>(null);
  const pending=useRef<ConfirmationAction|null>(null);
  function confirmAction(next:ConfirmationAction){
    if(pending.current)return;
    pending.current=next;setRequest(next);
  }
  function finish(accepted:boolean){
    const current=pending.current;
    pending.current=null;setRequest(null);
    if(accepted&&current)current.onConfirm();
  }
  const confirmationDialog=request?<ConfirmDialog title={request.title} confirmLabel={request.confirmLabel} danger={request.danger} onCancel={()=>finish(false)} onConfirm={()=>finish(true)}>{request.description}</ConfirmDialog>:null;
  return {confirmAction,confirmationDialog,confirmationOpen:!!request};
}
