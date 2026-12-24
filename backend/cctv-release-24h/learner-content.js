'use strict';
const err=(message,status)=>Object.assign(new Error(message),{status});
const visible=(status,id)=>status.next===id||status.completed.includes(id);
function courseSummary(release){
 return {courseId:release.course.id,nameEn:release.course.nameEn,nameAr:release.course.nameAr,durationHours:24,registrationOpen:false,reviewOnly:true,
 units:release.course.units.map(u=>({unit:u.unit,title:u.title,hours:u.hours,checkpoints:u.lessonCheckpoints.map(c=>({id:c.checkpoint,title:c.title,questionCount:5,passCount:4})),practiceCount:u.exerciseIds.length}))};
}
function lessonView(release,status,id){
 if(!visible(status,id))throw err('Lesson not available',404);
 const u=release.course.units.find(u=>u.lessonCheckpoints.some(c=>c.checkpoint===id));
 if(!u||!u.content)throw err('Lesson not available',404);
 if(u.unit===1){const l=u.content.lessons.find(l=>l.checkpoint===id);if(!l)throw err('Lesson not available',404);return {unit:1,mode:'theory',title:u.title,hours:3,lesson:l,reviewOnly:true};}
 const c=u.content;
 // Explicit safe projection: no release group objects or exam keys.
 return {unit:u.unit,mode:'practical',title:u.title,hours:u.hours,lesson:{checkpoint:id,title:u.title,objectives:[c.outcome],sections:[{title:{ar:'المبدأ',en:'Principle'},body:c.principle},{title:{ar:'التطبيق الموجّه',en:'Guided application'},body:c.walkthrough}],exercises:c.exercises.map(e=>({id:e.id,title:e.title,case:e.case,steps:e.steps,deliverable:e.deliverable}))},trainingSimulator:'https://securitytrainer2025.github.io/security-instructor/frontend/cctv-training-simulator.html',reviewOnly:true};
}
module.exports={courseSummary,lessonView};
