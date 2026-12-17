'use strict';

const learnerGates=require('./cctv-learner-gates');

const CCTV_CODE='CRS-CCTV-001';
const CCTV_SLUG='cctv-security-control-room-operations';
const STAGING_FRONTEND='https://si-staging-ui.onrender.com';
const QA_THRESHOLDS={theory:70,practical:80}; // Test-only thresholds, not a production course policy.
const POLICY='cctv-qa-v1';
const COURSE = Object.freeze({
  code:CCTV_CODE, slug:CCTV_SLUG,
  nameEn:'CCTV & Security Control Room Operations',
  nameAr:'مشغّلو الكاميرات وغرف التحكم الأمنية',
  category:'Security Operations / العمليات الأمنية',
  trainingType:'classroom', // QA workflow only. No production delivery mode is approved.
  descriptionEn:'Staging curriculum preview and instructor-assessed workflow test for CCTV operators and assistants.',
  descriptionAr:'معاينة تدريبية واختبار تجريبي لمسار التقييم بإشراف المدرب لمشغلي الكاميرات والمساعدين.',
  durationHours:40, level:'Beginner and experienced operators / مبتدئون وذوو خبرة',
  status:'draft', pilotOnly:true, courseCertificatePolicy:POLICY,
  trainingTopics:[
    ['Control room responsibilities and conduct','مسؤوليات غرفة التحكم والسلوك المهني','1'],
    ['Cameras, screens, and system checks','الكاميرات والشاشات وفحص الجاهزية','2'],
    ['Taking over and handing over shifts','استلام وتسليم الورديات','3'],
    ['Observation and incident recognition','الملاحظة والتعرّف على الحوادث','4'],
    ['Communication and escalation','الاتصالات والتصعيد','5'],
    ['Incident logs and reporting','سجلات الحوادث وإعداد التقارير','6'],
    ['Authorized playback and footage handling','مراجعة التسجيلات المصرّح بها والتعامل معها','7'],
    ['Privacy and access permissions','الخصوصية وصلاحيات الوصول','8'],
    ['Emergency coordination and system outages','التنسيق أثناء الطوارئ وأعطال الأنظمة','9'],
    ['Integrated simulation and practical assessment','محاكاة متكاملة وتقييم عملي','10']
  ],
  completionCriteria:'QA only: record the synthetic instructor-assessed pass against this enrollment before completion. Production rules are pending.'
});
const normalized=v=>String(v||'').trim().toLowerCase();
function isCctv(value){
  return value===CCTV_CODE||value===CCTV_SLUG;
}
function stagingReady(db, env=process.env){
  const expected=String(env.SI_TRAFFIC_STAGING_DB_NAME||'').trim();
  const email=normalized(env.SI_QA_TEST_EMAIL);
  return Boolean(db&&env.SI_DEPLOYMENT_ENV==='staging'&&
    env.SI_CCTV_STAGE_QA==='true'&&/staging/i.test(expected)&&
    db.databaseName===expected&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email));
}
function isQaCourse(course){
  return course?.code===CCTV_CODE&&course?.slug===CCTV_SLUG&&
    course?.status==='draft'&&course?.pilotOnly===true&&course?.courseCertificatePolicy===POLICY;
}
function canRegister(db,course,email,env=process.env){
  const approved=normalized(env.SI_QA_TEST_EMAIL);
  return stagingReady(db,env)&&isQaCourse(course)&&normalized(email)===approved;
}
async function seedStagingCctv(db, env=process.env){
  if(!stagingReady(db,env))return null;
  const collection=db.collection('trainingcourses');
  const key={$or:[{code:CCTV_CODE},{slug:CCTV_SLUG}]};
  const existing=await collection.findOne(key);
  if(existing){
    if(!isQaCourse(existing))throw new Error('CCTV fixture conflicts with an existing course');
    return existing;
  }
  const stamp=new Date();
  await collection.updateOne({code:CCTV_CODE},{$setOnInsert:{...COURSE,createdAt:stamp,updatedAt:stamp}},{upsert:true});
  const saved=await collection.findOne({code:CCTV_CODE});
  if(!isQaCourse(saved))throw new Error('Unexpected CCTV fixture after staging seed');
  return saved;
}
async function loadQaCourse(db, env=process.env){
  if(!stagingReady(db,env))return null;
  const row=await db.collection('trainingcourses').findOne({code:CCTV_CODE,slug:CCTV_SLUG});
  return isQaCourse(row)?row:null;
}
function qaAssessmentFields(input, score){
  const component=input.component;
  if(!Object.hasOwn(QA_THRESHOLDS,component)||!Number.isFinite(score)||score<0||score>100){
    throw new Error('Enter a CCTV theory or practical score from 0 to 100');
  }
  const criticalFailures=component==='practical'?input.criticalFailures:0;
  if(!Number.isInteger(criticalFailures)||criticalFailures<0||criticalFailures>30){
    throw new Error('Enter the number of critical practical failures (0–30)');
  }
  return {component,criticalFailures,assessmentPolicy:POLICY,
    result:score>=QA_THRESHOLDS[component]&&criticalFailures===0?'pass':'fail'};
}
async function hasQaPass(db,enrollment,course,email,env=process.env){
  if(enrollment?.courseId!==CCTV_CODE||
    !['pending','confirmed','active','completed'].includes(enrollment.status)||
    !canRegister(db,course,email,env))return false;
  const results=await Promise.all(Object.keys(QA_THRESHOLDS).map(component=>
    db.collection('assessmentresults').find({
      enrollmentId:enrollment.enrollmentId,traineeId:enrollment.traineeId,courseId:CCTV_CODE,
      assessmentPolicy:POLICY,component
    }).sort({attempt:-1}).limit(1).next()));
  return results.every(result=>result?.result==='pass'&&
    Number.isFinite(result.score)&&result.score>=QA_THRESHOLDS[result.component]&&
    result.score<=100&&result.criticalFailures===0);
}
async function canCompleteQa(db,enrollment,env=process.env){
  if(!stagingReady(db,env)||env.SI_CCTV_LEARNER_QA!=='true'||enrollment?.cctvTrack!==learnerGates.TRACK)return false;
  const [course,trainee]=await Promise.all([loadQaCourse(db,env),
    db.collection('trainees').findOne({traineeId:enrollment.traineeId},{projection:{email:1}})]);
  if(!canRegister(db,course,trainee?.email,env))return false;
  return (await learnerGates.readLearnerProgress(db,enrollment)).eligible;
}
module.exports={CCTV_CODE,CCTV_SLUG,STAGING_FRONTEND,COURSE,isCctv,stagingReady,isQaCourse,canRegister,seedStagingCctv,loadQaCourse,qaAssessmentFields,hasQaPass,canCompleteQa};
