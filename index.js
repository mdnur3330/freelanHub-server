require("dotenv").config();
const express = require("express");
const app = express();

const cors = require("cors");
const admin = require("firebase-admin");

const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const PORT = 4000;

app.use(cors());
app.use(express.json());


const uri = "mongodb://127.0.0.1:27017";


// Stripe Setup   
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});


const decoded = Buffer.from(process.env.FIREBASE_SERVICE_KEY, 'base64').toString('utf8')
const serviceAccount = JSON.parse(decoded)

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});


const verifyTOken = async (req,res,next)=>{
  const authHeader = req.headers.authorization;
  if(!authHeader || !authHeader.startsWith('Bearer ')){
    return res.status(404).send({message:"UnAuthorize access"})
  }

  const token = authHeader.split(" ")[1]
  try{
    const decoded = await admin.auth().verifyIdToken(token)
    req.decoded = decoded
    console.log(decoded);
    next()
  }catch{
    return res.status(404).send({message: "UnAuthorize access"})
  }

}

const emailVerifay = (req,res,next)=>{
  if(req.query.email !== req.decoded.email){
    return res.status(404).send({message: "forbeden access"})
  }
  next()
}


async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    await client.connect();

    const db = client.db("TaskBazaar");
    const userData = db.collection("userData");
    const addTask = db.collection("addTask");
    const submitetedTask = db.collection("submitetedTask");
    const paymentCollection = db.collection("payments");
    const withdrawCollection = db.collection("withdraw");
    const notificationCollection = db.collection("notifications");



    app.get('/get-all-user',async(req,res)=>{
      const result = await userData.find().toArray()
      res.send(result)
    })

    app.get("/top-workers", async (req, res) => {
      try {
        const topWorkers = await userData
          .aggregate([
            {
              $match: { role: "Worker" },
            },
            {
              $sort: { coins: -1 },
            },
            {
              $limit: 6,
            },
          ])
          .toArray();

        res.send(topWorkers);
      } catch (error) {
        console.error("Error in /top-workers route:", error);
        res.status(500).send({ message: "Server error", error });
      }
    });

    app.get("/coin-role/:email", async (req, res) => {
      const email = req.params.email;
      const query = { email: email };
      const result = await userData.findOne(query);
      res.send({
        role: result?.role,
        coin: result?.coin,
        user: result?.name,
        img: result?.image,
        email: result?.email,
        wallet:result?.wallet
      });
    });


    app.get('/all-task',async(req,res)=>{
      const result = await addTask.find().toArray()
      res.send(result)
    })

    app.get("/payment-history/:email", async (req, res) => {
      const email = req.params.email;
      const result = await paymentCollection
        .find({ email })
        .sort({ date: -1 })
        .toArray();
      res.send(result);
    });

    app.get("/my-task/:email", verifyTOken, async (req, res) => {
      const email = req.params.email;
      const query = { buyer: email };
      const result = await addTask.find(query).toArray();
      res.send(result);
    });


    app.get("/my-submissoin/:email", verifyTOken, async (req, res) => {
      const email = req.params.email;
      const page = parseInt(req.query.page) || 0; 
      const limit = parseInt(req.query.limit)
       const skip = page * limit;
      const query = { worker_email: email };

      const result = await submitetedTask
      .find(query)
      .skip(skip)
      .limit(limit)
      .toArray();
       const total = await submitetedTask.countDocuments(query);

    res.send({
    totalTasks: total,
    tasks: result,
  });
    });

   


    app.get("/task-list-worker", async (req, res) => {
      const result = await addTask.find({ worker: { $gt: 0 } }).toArray();
      res.send(result);
    });

    app.get("/task-datails/:id", async (req, res) => {
      const { id } = req.params;
      const result = await addTask.findOne({ _id: new ObjectId(id) });
      res.send(result);
    });



  //  Buyer will see his total task Count  get route

app.get('/buyer-stats',verifyTOken,async(req,res)=>{
   const email =  req.decoded.email;

   const task = await addTask.find({buyer:email}).toArray()

   const totalTasks = task.length
   const pendingWorkers = task.reduce((sum, task) => sum + task.worker, 0)

   const totalPaid = task.reduce(
    (sum, task) => sum + (task.worker * task.amount) , 0
   )

   res.send({
    totalTasks,
    totalPaid,
    pendingWorkers,
   })
})



 //  worker will see his total task submisson pending or approved Count  get route

app.get('/worker-stats',verifyTOken,async(req,res)=>{
   const email =  req.decoded.email;
   const allTask = await submitetedTask.countDocuments({worker_email:email})
   const pendingTask = await submitetedTask.countDocuments({worker_email:email,status:"pending"})

  const approvedSubmissions = await submitetedTask.find({worker_email:email,status:"approved"}).toArray()

   const totalEarning  = approvedSubmissions.reduce((sum,task)=>{
    return sum + (task.payable_amount || 0)
   },0);

   res.send({
    allTask,
    pendingTask,
    totalEarning,
   })
})




// admin will see total buyer and werker  get route
app.get("/admin-stats", async (req, res) => {
      const users = await userData.find().toArray()
      const totalWorker = await userData.countDocuments({ role: "Worker" });
      const totalBuyer = await userData.countDocuments({ role: "Buyer" });
      const totalCoin = users.reduce((sum, user) => sum + (user.coin || 0),0)
      const payments = await paymentCollection.find().toArray()
      const totalPayments = payments.reduce((sum, pay) => sum + (pay.price|| 0),0)
      res.send({ totalBuyer, totalWorker, totalCoin, totalPayments});
    });



    app.get("/user-details/:email", async (req, res) => {
      const { email } = req.params;
      const result = await userData.findOne({ email: email });
      res.send(result);
    });

    app.get("/task-to-review", async (req, res) => {
      const { email, role, status } = req.query;
      console.log(email);

      if (!email || !role || !status) {
        return res
          .status(400)
          .send({ error: "Email, role, and status are required" });
      }
      const field = role === "Worker" ? "worker_email" : "buyer_email";
      const query = {
        [field]: email,
        status: status,
      };
      const result = await submitetedTask.find(query).toArray();
      res.send(result);
    });

  //  Payment withdraw get route
    app.get('/withdraw',async(req,res)=>{
      // const {email} = req.params;
      const query = {status:"pending"}
      const result = await withdrawCollection.find(query).toArray()
      res.send(result)
    })


    

    app.post("/user-data", async (req, res) => {
      const user = req.body;
      const result = await userData.insertOne(user);
      res.send(result);
    });

    app.post("/submiteted-task", async (req, res) => {
      const task = req.body;
      const insertResult = await submitetedTask.insertOne(task);
      if (insertResult.acknowledged) {
        const id = req.body.taskId;
        const updateResult = await addTask.updateOne(
          { _id: new ObjectId(id) },
          { $inc: { worker: -1 } }
        );


        await notificationCollection.insertOne({
       toEmail: task.buyer_email,
       message: `${task.worker_name} submitted task: "${task.task_title}"`,
      actionRoute: "/dashboard/buyer-home",
      time: new Date()
      });


        return res.send({
          insertedId: insertResult.insertedId,
          updatedCount: updateResult.modifiedCount,
        });
      } else {
        return res.status(500).send({ error: "Insert failed" });
      }
    });

    

    app.post("/add-task", async (req, res) => {
      const data = req.body;
      const { buyer, total } = req.body;
      const result = await addTask.insertOne(data);
      if (result.acknowledged) {
        const query = { email: buyer };
        const updateDoc = {
          $inc: { coin: -total },
        };

        const result = await userData.updateOne(query, updateDoc);
        return res.send({
          message: "update coin",
          added: "new job added",
        });
      }
    });


    // Create Payment withdraw request post route
    app.post('/withdraw/:email',async(req,res)=>{
      const {email} = req.params;
      const query = {email: email}
      const withdrawData = req.body;
      const result = await withdrawCollection.insertOne(withdrawData);
      
      if(result.insertedId){
        const coin = withdrawData.withdrawalCoin;
        const updateCoin = await userData.updateOne(query,{$inc:{coin: -coin}})
        res.send({update: updateCoin,
          post: result
        })
      }
    })
    

    // Create Payment Intent
    app.post("/create-payment-intent", async (req, res) => {
      const { price } = req.body;

      const paymentIntent = await stripe.paymentIntents.create({
        amount: price * 100, // cents
        currency: "usd",
        payment_method_types: ["card"],
      });

      res.send({ clientSecret: paymentIntent.client_secret });
    });

    // Save Payment + Update Coin
    app.post("/payment-success", async (req, res) => {
      const { email, coins, transactionId, price } = req.body;

      const result = await paymentCollection.insertOne(req.body);

      await userData.updateOne({ email }, { $inc: { coin: coins } });

      res.send({ success: true });
    });

    app.put("/update-task/:id", async (req, res) => {
      const updateFild = req.body;
      const updateDoc = {
        $set: {
          task_title: updateFild.task_title,
          task_detail: updateFild.task_detail,
          submission_info: updateFild.submission_info,
        },
      };
      const result = await addTask.updateOne(
        { _id: new ObjectId(req.params.id) },
        updateDoc
      );
      res.send(result);
    });



    app.put('/update-role/:id',async(req,res)=>{
      const id = req.params.id
      const {value} = req.body
      const updateDoc = await userData.updateOne({_id: new ObjectId(id)},{$set:{role:value}})
      res.send(updateDoc)
    })



    //  create withdraw approve route 

    app.patch('/withdraw-status/:id',async(req,res)=>{
      const {id} = req.params;
      const {status,email, amount} = req.body
      console.log(id);
      const query = {_id: new ObjectId(id)}
      const result = await withdrawCollection.updateOne(query,{$set:{status: status}})
      
      if(result.modifiedCount > 0){
        const query = {email: email}
        const updateDoc = {
          $inc:{wallet: amount } 
        }
        const result = await userData.updateOne(query, updateDoc)
        await notificationCollection.insertOne({
  toEmail: email,
  message: `Your withdrawal of $${amount} has been ${status}.`,
  actionRoute: "/dashboard/worker-home",
  time: new Date()
});

        res.send(result)
      }
    })

    app.patch("/update-submission-status/:id", async (req, res) => {
      const { id } = req.params;
      const query = { _id: new ObjectId(id) };
      const {status,buyer} = req.body
      const result = await submitetedTask.updateOne(query, {
        $set: { status: status },
      });
      if (result.acknowledged) {
        const { worker_email, payable_amount ,task_title } = await submitetedTask.findOne(
          query
        );
        const updateDoc = {
          $inc: { coin: payable_amount },
        };
        const updateWorkerCoin = await userData.updateOne({
          email: worker_email,
        },updateDoc);


        await notificationCollection.insertOne({
  toEmail: worker_email,
  message: `You have earned ${payable_amount} from ${buyer} for completing "${task_title}"`,
  actionRoute: "/dashboard/worker-home",
  time: new Date()
});

       
      }
      res.send(result);
    });



//  after delete ro remove task coin will refand to buyer

    app.delete("/submission-reject/:id", async (req, res) => {
      const { id } = req.params;
      const submissionTask = await submitetedTask.findOne({
        _id: new ObjectId(id),
      });
  

      if (!submissionTask) {
        return res
          .status(400)
          .send({ error: "taskId is required in request body" });
      }
      const {taskId,required_workers_left,payable_amount,buyer_email, worker_email,task_title} = submissionTask
      const resultWorker = await addTask.updateOne(
        { _id: new ObjectId(taskId) },
        { $inc: { worker: 1 } }
      );

        const coin = required_workers_left * payable_amount;
      const buyerCoinIncr = await userData.updateOne({email:buyer_email},{$inc:{coin: coin}})

      const rejectWorker = await submitetedTask.deleteOne({
        _id: new ObjectId(id),
      });

      await notificationCollection.insertOne({
  toEmail: worker_email,
  message: `Your submission for "${task_title}" was rejected.`,
  actionRoute: "/dashboard/worker-home",
  time: new Date()
});



      res.send({ update: resultWorker, delete: rejectWorker });
    });





    app.delete('/delete-user/:id',async(req,res)=>{
        const {id} = req.params;
        const result = await userData.deleteOne({_id: new ObjectId(id)})
        console.log(result);
    })


    app.get('/notifications/:email', async (req, res) => {
  const { email } = req.params;
  const result = await notificationCollection.find({ toEmail: email }).sort({ time: -1 }).toArray();
  res.send(result);
});

app.delete('/notifications/:id', async (req, res) => {
  const result = await notificationCollection.deleteOne({ _id: new ObjectId(req.params.id) });
  res.send(result);
});

app.delete('/notifications/clear/:email', async (req, res) => {
  const result = await notificationCollection.deleteMany({ toEmail: req.params.email });
  res.send(result);
});


    app.delete("/delete-task/:id", async (req, res) => {
      const id = req.params.id;
      const task = await addTask.findOne({ _id: new ObjectId(id) });

      if (!task) {
        return res.status(404).send({ message: "task is not found" });
      }

      const { amount, worker, buyer } = task;
      const multiply = amount * worker;

      // Update coin of buyer
      const updateResult = await userData.updateOne(
        { email: buyer },
        { $inc: { coin: multiply } }
      );

      const deleteResult = await addTask.deleteOne({ _id: new ObjectId(id) });

      res.send({
        success: true,
        updated: updateResult.modifiedCount > 0,
        deleted: deleteResult.deletedCount > 0,
      });
    });
    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("TaskBazaar server site is conected");
});

app.listen(PORT, (req, res) => {
  console.log("TaskBazaar server is runnig");
});



