const realFetch = globalThis.fetch;
globalThis.fetch = async (request, options) => {
  if (String(request).startsWith("https://gymdrobe-native-qa.invalid/api/products")) return Response.json({success:true,products:[{id:"000000000000000000000001",name:"Black native test tee",slug:"black-native-test-tee",price:599,images:["/brand/app-icon-192.webp"]}],total:1});
  return realFetch(request, options);
};
