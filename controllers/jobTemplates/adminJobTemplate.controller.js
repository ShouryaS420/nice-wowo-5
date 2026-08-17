import mongoose from "mongoose";
import { listMasters, upsertMaster, listTemplates, createTemplate, getTemplate, addVersion, publishVersion } from "../../services/jobTemplates/jobTemplate.service.js";
const actor = req => ({ id: req.admin.id });
const fail = (res, e) => res.status(e?.code ? 400 : 500).json({ success: false, code: e?.code || "SERVER_ERROR", message: e.message });
export async function getMasters(req,res){ try{return res.json({success:true,data:await listMasters(req.query)});}catch(e){return fail(res,e);} }
export async function saveMaster(req,res){ try{return res.status(201).json({success:true,data:await upsertMaster({payload:req.body||{},actor:actor(req)})});}catch(e){return fail(res,e);} }
export async function getTemplates(req,res){ try{return res.json({success:true,data:await listTemplates(req.query)});}catch(e){return fail(res,e);} }
export async function saveTemplate(req,res){ try{return res.status(201).json({success:true,data:await createTemplate({payload:req.body||{},actor:actor(req)})});}catch(e){return fail(res,e);} }
export async function getTemplateById(req,res){ try{if(!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({success:false,code:"INVALID_TEMPLATE_ID"}); const data=await getTemplate(req.params.id); return data?res.json({success:true,data}):res.status(404).json({success:false,code:"TEMPLATE_NOT_FOUND"});}catch(e){return fail(res,e);} }
export async function createTemplateVersion(req,res){ try{const data=await addVersion({templateId:req.params.id,payload:req.body||{},actor:actor(req)}); return data?res.status(201).json({success:true,data}):res.status(404).json({success:false,code:"TEMPLATE_NOT_FOUND"});}catch(e){return fail(res,e);} }
export async function publishTemplateVersion(req,res){ try{const data=await publishVersion({templateId:req.params.id,version:req.params.version,actor:actor(req)}); return data?res.json({success:true,data}):res.status(404).json({success:false,code:"TEMPLATE_NOT_FOUND"});}catch(e){return fail(res,e);} }
